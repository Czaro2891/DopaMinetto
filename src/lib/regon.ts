export function isValidPolishRegon(regon: string): boolean {
  const cleaned = regon.replace(/\s+/g, "");
  // Dozwolone długości: 9 lub 14 cyfr
  if (!/^\d{9}$/.test(cleaned) && !/^\d{14}$/.test(cleaned)) return false;

  // Algorytm sumy kontrolnej dla REGON 9-cyfrowej
  if (cleaned.length === 9) {
    const weights = [8, 9, 1, 9, 1, 9, 1, 9, 1];
    let sum = 0;
    for (let i = 0; i < 9; i++) {
      sum += Number(cleaned[i]) * weights[i];
    }
    const check = sum % 11;
    if (check === 10) return Number(cleaned[8]) === 0; // kontrolna cyfra 0 przy reszcie 10
    return Number(cleaned[8]) === check;
  }

  // Algorytm sumy kontrolnej dla REGON 14-cyfrowej
  if (cleaned.length === 14) {
    const weights = [2, 4, 8, 5, 4, 1, 6, 7, 2, 4, 1, 6, 7, 2];
    let sum = 0;
    for (let i = 0; i < 14; i++) {
      sum += Number(cleaned[i]) * weights[i];
    }
    const check = sum % 11;
    if (check === 10) return Number(cleaned[13]) === 0;
    return Number(cleaned[13]) === check % 10; // ostatnia cyfra to reszta z dzielenia przez 10
  }

  return false;
}