'use client';

import { useCallback, useEffect, useState } from 'react';
import AppShell from '@/components/AppShell';
import { Card, Badge, EmptyState, Loading } from '@/components/ui';
import { api } from '@/lib/api';
import { useToast } from '@/lib/toast';
import { LowStockSuggestion, RestockForecast, RecipeSuggestion, GroceryList, Paginated } from '@/lib/types';
import { fmtQty } from '@/components/ui';

function Suggestions() {
  const toast = useToast();
  const [tab, setTab] = useState<'low' | 'forecast' | 'recipes'>('low');
  const [low, setLow] = useState<LowStockSuggestion[]>([]);
  const [forecast, setForecast] = useState<RestockForecast[]>([]);
  const [recipes, setRecipes] = useState<RecipeSuggestion[]>([]);
  const [lists, setLists] = useState<GroceryList[]>([]);
  const [targetList, setTargetList] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    const [l, f, r, gl] = await Promise.allSettled([
      api<LowStockSuggestion[]>('/suggestions/low-stock'),
      api<RestockForecast[]>('/suggestions/restock-predictions'),
      api<RecipeSuggestion[]>('/suggestions/recipes'),
      api<Paginated<GroceryList> | GroceryList[]>('/grocery-lists', { query: { status: 'ACTIVE', limit: 50 } }),
    ]);
    if (l.status === 'fulfilled') setLow(Array.isArray(l.value) ? l.value : []);
    if (f.status === 'fulfilled') setForecast(Array.isArray(f.value) ? f.value : []);
    if (r.status === 'fulfilled') setRecipes(Array.isArray(r.value) ? r.value : []);
    if (gl.status === 'fulfilled') {
      const d = gl.value;
      const arr = Array.isArray(d) ? d : d?.items ?? [];
      setLists(arr);
      if (!targetList && arr[0]) setTargetList(arr[0].id);
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const applyToList = async () => {
    if (!targetList) { toast('Create an active grocery list first', 'error'); return; }
    try {
      const itemIds = selected.size ? [...selected] : undefined;
      const res: any = await api('/suggestions/apply-to-grocery-list', {
        method: 'POST',
        body: { groceryListId: targetList, itemIds },
      });
      toast(`Added ${res?.createdCount ?? 0} suggestions to list (${res?.skippedCount ?? 0} skipped)`);
      setSelected(new Set());
      load();
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const confTone = (c: string) => (c === 'HIGH' ? 'green' : c === 'MEDIUM' ? 'blue' : c === 'LOW' ? 'amber' : 'gray');

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="tabs">
        <button className={tab === 'low' ? 'active' : ''} onClick={() => setTab('low')}>Low stock restock ({low.length})</button>
        <button className={tab === 'forecast' ? 'active' : ''} onClick={() => setTab('forecast')}>Run-out forecast ({forecast.length})</button>
        <button className={tab === 'recipes' ? 'active' : ''} onClick={() => setTab('recipes')}>Recipe matches ({recipes.length})</button>
      </div>

      {tab === 'low' && (
        <Card
          title="Restock suggestions"
          action={
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <select value={targetList} onChange={(e) => setTargetList(e.target.value)} style={{ width: 'auto', fontSize: 13, padding: '6px 8px' }}>
                {lists.length === 0 && <option value="">No active lists</option>}
                {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
              <button className="btn sm" onClick={applyToList} disabled={lists.length === 0}>Add to list</button>
            </div>
          }
        >
          {loading ? <Loading /> : low.length === 0 ? (
            <EmptyState icon="✨" text="No low-stock items. Your pantry is well stocked!" />
          ) : (
            <table>
              <thead><tr><th></th><th>Item</th><th>Usable</th><th>Pending</th><th>Min</th><th>Suggested</th></tr></thead>
              <tbody>
                {low.map((s) => (
                  <tr key={s.itemId}>
                    <td>
                      <input
                        type="checkbox"
                        style={{ width: 'auto' }}
                        checked={selected.has(s.itemId)}
                        onChange={(e) => {
                          const n = new Set(selected);
                          e.target.checked ? n.add(s.itemId) : n.delete(s.itemId);
                          setSelected(n);
                        }}
                      />
                    </td>
                    <td><strong>{s.name}</strong><div style={{ color: 'var(--muted)', fontSize: 12 }}>{s.category}</div></td>
                    <td>{fmtQty(s.usableStock)} {s.defaultUnit}</td>
                    <td>{fmtQty(s.pendingGroceryQty)}</td>
                    <td>{fmtQty(s.minStockQty)}</td>
                    <td><Badge tone="amber">+{fmtQty(s.recommendedRestockQty)} {s.defaultUnit}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      {tab === 'forecast' && (
        <Card title="Predicted stock run-out (statistical forecast, 30d lookback)">
          {loading ? <Loading /> : forecast.length === 0 ? (
            <EmptyState icon="📉" text="Not enough consumption data yet." />
          ) : (
            <table>
              <thead><tr><th>Item</th><th>Usable</th><th>Avg/day</th><th>Days left</th><th>Suggested</th><th>Confidence</th></tr></thead>
              <tbody>
                {forecast.map((f) => (
                  <tr key={f.itemId}>
                    <td><strong>{f.itemName}</strong></td>
                    <td>{fmtQty(f.usableStock)} {f.unit}</td>
                    <td>{f.averageDailyConsumption != null ? fmtQty(f.averageDailyConsumption) : '—'}</td>
                    <td>{f.estimatedDaysRemaining != null ? `${Math.round(f.estimatedDaysRemaining)}d` : '—'}</td>
                    <td>{f.suggestedQuantity > 0 ? `+${fmtQty(f.suggestedQuantity)} ${f.unit}` : '—'}</td>
                    <td><Badge tone={confTone(f.confidence)}>{f.confidence.replace(/_/g, ' ')}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      {tab === 'recipes' && (
        <Card title="Recipes you can cook soon">
          {loading ? <Loading /> : recipes.length === 0 ? (
            <EmptyState icon="🍳" text="No recipes yet. Add recipes to get ingredient-match suggestions." />
          ) : (
            <table>
              <thead><tr><th>Recipe</th><th>Servings</th><th>Prep</th><th>Match</th><th>Missing</th></tr></thead>
              <tbody>
                {recipes.map((r) => (
                  <tr key={r.recipeId}>
                    <td><strong>{r.name}</strong>{r.usesExpiringItems && <> <Badge tone="amber">uses expiring</Badge></>}</td>
                    <td>{r.servings ?? '—'}</td>
                    <td>{r.prepTime != null ? `${r.prepTime}m` : '—'}</td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <div className="progress" style={{ width: 80 }}><div style={{ width: `${r.matchPercentage}%` }} /></div>
                        <span style={{ fontSize: 12 }}>{r.matchPercentage}%</span>
                      </div>
                    </td>
                    <td>{r.canCook ? <Badge tone="green">Ready</Badge> : <Badge tone="red">{r.missingCount ?? r.missing?.length ?? 0} missing</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}
    </div>
  );
}

export default function Page() {
  return <AppShell><Suggestions /></AppShell>;
}
