export function formatCurrency(amount: number | null | undefined, currency = 'CAD'): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return '—';
  }
  const abs = Math.abs(amount).toLocaleString('en-CA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const sign = amount < 0 ? '-' : '';
  if (currency.toUpperCase() === 'CAD') {
    return `${sign}$${abs}`;
  }
  return `${sign}${abs} ${currency.toUpperCase()}`;
}

export function formatSignedCad(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return '—';
  }
  const abs = Math.abs(amount).toLocaleString('en-CA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (amount > 0) return `+$${abs}`;
  if (amount < 0) return `-$${abs}`;
  return `$${abs}`;
}

/**
 * Safely evaluates simple arithmetic expressions like "12.50+4.99" or "25*2"
 * used during rapid Excel-style amount entry. Returns positive absolute value or null.
 */
export function evaluatePositiveAmount(raw: string): number | null {
  const cleaned = raw.replace(/[$,\s]/g, '').replace(/^=/, '');
  if (!cleaned) return null;
  // Allow only digits, decimal points, +, -, *, /, parentheses
  if (!/^[0-9.+\-*/()]+$/.test(cleaned)) {
    return null;
  }
  // Recursive-descent parser (no eval / Function constructor)
  let pos = 0;

  function parseExpression(): number {
    let val = parseTerm();
    while (pos < cleaned.length && (cleaned[pos] === '+' || cleaned[pos] === '-')) {
      const op = cleaned[pos++];
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
    }
    return val;
  }

  function parseTerm(): number {
    let val = parseFactor();
    while (pos < cleaned.length && (cleaned[pos] === '*' || cleaned[pos] === '/')) {
      const op = cleaned[pos++];
      const rhs = parseFactor();
      if (op === '/' && rhs === 0) return Number.NaN;
      val = op === '*' ? val * rhs : val / rhs;
    }
    return val;
  }

  function parseFactor(): number {
    if (cleaned[pos] === '+') {
      pos++;
      return parseFactor();
    }
    if (cleaned[pos] === '-') {
      pos++;
      return -parseFactor();
    }
    if (cleaned[pos] === '(') {
      pos++;
      const val = parseExpression();
      if (cleaned[pos] !== ')') return Number.NaN;
      pos++;
      return val;
    }
    const start = pos;
    let dotCount = 0;
    while (pos < cleaned.length && ((cleaned[pos] >= '0' && cleaned[pos] <= '9') || cleaned[pos] === '.')) {
      if (cleaned[pos] === '.') dotCount++;
      pos++;
    }
    if (start === pos || dotCount > 1) return Number.NaN;
    return Number.parseFloat(cleaned.slice(start, pos));
  }

  const result = parseExpression();
  if (pos !== cleaned.length || !Number.isFinite(result)) {
    return null;
  }
  const absVal = Math.round(Math.abs(result) * 100) / 100;
  return absVal > 0 ? absVal : null;
}

export function splitTimestamp(ts: string): { date: string; time: string } {
  const parts = ts.trim().replace('T', ' ').split(' ');
  return {
    date: parts[0] || '',
    time: parts[1] || '00:00:00',
  };
}

export function normalizeTime(raw: string): string {
  const s = raw.trim();
  if (/^\d{2}:\d{2}:\d{2}$/.test(s)) return s;
  if (/^\d{2}:\d{2}$/.test(s)) return `${s}:00`;
  return '00:00:00';
}
