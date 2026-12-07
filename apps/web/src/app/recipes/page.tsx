'use client';

import { useCallback, useEffect, useState } from 'react';
import AppShell from '@/components/AppShell';
import { Card, Badge, EmptyState, Loading, Modal, Field, fmtQty } from '@/components/ui';
import { api } from '@/lib/api';
import { useToast } from '@/lib/toast';
import { UNITS, Recipe, RecipeIngredient, InventoryItem, Paginated } from '@/lib/types';

function RecipesPage() {
  const toast = useToast();
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Recipe | null>(null);
  const [form, setForm] = useState<any>({ name: '', description: '', servings: 2, prepTime: '', ingredients: [] as any[] });
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<Paginated<Recipe> | Recipe[]>('/recipes', { query: { limit: 100 } });
      setRecipes(Array.isArray(res) ? res : res.items ?? []);
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  const openCreate = async () => {
    setEditing(null);
    setForm({ name: '', description: '', servings: 2, prepTime: '', ingredients: [] });
    setShowForm(true);
    try {
      const res = await api<Paginated<InventoryItem>>('/inventory/items', { query: { limit: 100 } });
      setItems(res.items ?? []);
    } catch { setItems([]); }
  };

  const openEdit = (r: Recipe) => {
    setEditing(r);
    setForm({
      name: r.name, description: r.description ?? '', servings: r.servings ?? 2,
      prepTime: r.prepTime ?? '', instructions: r.instructions ?? '',
      ingredients: (r.ingredients ?? []).map((i) => ({
        itemId: i.itemId, quantity: Number(i.quantity), unit: i.unit, notes: i.notes ?? '',
      })),
    });
    setShowForm(true);
    api<Paginated<InventoryItem>>('/inventory/items', { query: { limit: 100 } })
      .then((res) => setItems(res.items ?? [])).catch(() => {});
  };

  const save = async () => {
    setBusy(true);
    try {
      const payload = {
        name: form.name,
        description: form.description || undefined,
        servings: Number(form.servings) || 2,
        prepTime: form.prepTime === '' ? undefined : Number(form.prepTime),
        instructions: form.instructions || undefined,
        ingredients: form.ingredients
          .filter((i: any) => i.itemId)
          .map((i: any) => ({ itemId: i.itemId, quantity: Number(i.quantity) || 1, unit: i.unit, notes: i.notes || undefined })),
      };
      if (editing) await api(`/recipes/${editing.id}`, { method: 'PATCH', body: payload });
      else await api('/recipes', { method: 'POST', body: payload });
      toast('Recipe saved');
      setShowForm(false);
      load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const remove = async (r: Recipe) => {
    if (!confirm(`Delete "${r.name}"?`)) return;
    try {
      await api(`/recipes/${r.id}`, { method: 'DELETE' });
      toast('Recipe deleted');
      load();
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const addToGrocery = async (r: Recipe) => {
    try {
      // use first active list or ask user to create one
      const gl: any = await api('/grocery-lists', { method: 'POST', body: { name: `${r.name} ingredients` } });
      await api(`/recipes/${r.id}/add-to-grocery-list`, {
        method: 'POST', body: { groceryListId: gl.id ?? gl.groceryList?.id },
      });
      toast(`Created grocery list for ${r.name}`);
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const setIng = (idx: number, patch: any) => {
    const ings = [...form.ingredients];
    ings[idx] = { ...ings[idx], ...patch };
    setForm({ ...form, ingredients: ings });
  };

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button className="btn" onClick={openCreate}>+ New recipe</button>
      </div>
      <div className="grid cols-3">
        {loading ? <Loading /> : recipes.length === 0 ? (
          <div className="card" style={{ gridColumn: '1 / -1' }}><EmptyState icon="🍳" text="No recipes yet. Add one to match it against your pantry." /></div>
        ) : recipes.map((r) => (
          <Card key={r.id} title={r.name} action={<Badge tone="blue">{r.servings ?? 2} servings</Badge>}>
            {r.description && <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 0 }}>{r.description}</p>}
            <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 10 }}>
              {r.prepTime != null && <>⏱ {r.prepTime} min prep · </>}
              {r.ingredients?.length ?? 0} ingredients
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn sm" onClick={() => addToGrocery(r)}>→ Grocery list</button>
              <button className="btn ghost sm" onClick={() => openEdit(r)}>Edit</button>
              <button className="btn ghost sm" onClick={() => remove(r)}>Delete</button>
            </div>
          </Card>
        ))}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title={editing ? 'Edit recipe' : 'New recipe'} wide>
        <div className="form-grid">
          <Field label="Name *"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Servings"><input type="number" min={1} value={form.servings} onChange={(e) => setForm({ ...form, servings: e.target.value })} /></Field>
          <Field label="Prep time (min)"><input type="number" min={0} value={form.prepTime} onChange={(e) => setForm({ ...form, prepTime: e.target.value })} /></Field>
          <Field label="Description"><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        </div>
        <Field label="Instructions"><textarea rows={3} value={form.instructions ?? ''} onChange={(e) => setForm({ ...form, instructions: e.target.value })} /></Field>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '10px 0' }}>
          <strong style={{ fontSize: 14 }}>Ingredients</strong>
          <button className="btn ghost sm" onClick={() => setForm({ ...form, ingredients: [...form.ingredients, { itemId: '', quantity: 1, unit: 'PIECE' }] })}>+ Add</button>
        </div>
        {form.ingredients.map((ing: any, idx: number) => (
          <div key={idx} className="form-grid" style={{ marginBottom: 8, alignItems: 'end' }}>
            <Field label="Item">
              <select value={ing.itemId} onChange={(e) => setIng(idx, { itemId: e.target.value })}>
                <option value="">— choose —</option>
                {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </Field>
            <Field label="Qty"><input type="number" step="0.001" min={0.001} value={ing.quantity} onChange={(e) => setIng(idx, { quantity: e.target.value })} /></Field>
            <Field label="Unit">
              <select value={ing.unit} onChange={(e) => setIng(idx, { unit: e.target.value })}>
                {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </Field>
            <button className="btn ghost sm" style={{ marginBottom: 12 }} onClick={() => setForm({ ...form, ingredients: form.ingredients.filter((_: any, j: number) => j !== idx) })}>✕</button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 10 }}>
          <button className="btn secondary" onClick={() => setShowForm(false)}>Cancel</button>
          <button className="btn" disabled={busy || !form.name} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </Modal>
    </div>
  );
}

export default function Page() {
  return <AppShell><RecipesPage /></AppShell>;
}
