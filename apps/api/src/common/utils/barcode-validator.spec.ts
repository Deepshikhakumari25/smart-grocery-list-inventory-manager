import { validateBarcode } from './barcode-validator';

describe('validateBarcode', () => {
  it('validates EAN-13, UPC-A, and EAN-8 check digits', () => {
    expect(validateBarcode('3017620422003')).toEqual({
      valid: true,
      normalized: '3017620422003',
      format: 'EAN_13',
    });
    expect(validateBarcode('036000291452')).toEqual({
      valid: true,
      normalized: '036000291452',
      format: 'UPC_A',
    });
    expect(validateBarcode('96385074')).toEqual({
      valid: true,
      normalized: '96385074',
      format: 'EAN_8',
    });
  });

  it('rejects bad check digits, non-digits, and unsupported lengths', () => {
    expect(validateBarcode('3017620422004').valid).toBe(false);
    expect(validateBarcode('abc1234567890').valid).toBe(false);
    expect(validateBarcode('123456').valid).toBe(false);
  });
});
