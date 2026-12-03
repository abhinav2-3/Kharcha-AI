const BUSINESS_KEYWORDS = new Set([
  'mart',
  'vmart',
  'store',
  'stores',
  'traders',
  'trading',
  'enterprises',
  'enterprise',
  'solutions',
  'services',
  'service',
  'foods',
  'food',
  'restaurant',
  'restaurants',
  'cafe',
  'coffee',
  'bakery',
  'sweets',
  'dairy',
  'pani',
  'dhaba',
  'hotel',
  'hotels',
  'resorts',
  'pharmacy',
  'pharma',
  'medical',
  'medicals',
  'chemist',
  'hospital',
  'clinic',
  'diagnostics',
  'labs',
  'motors',
  'auto',
  'fuels',
  'fuel',
  'petrol',
  'petroleum',
  'pump',
  'telecom',
  'communications',
  'mobile',
  'electronics',
  'electricals',
  'hardware',
  'stationery',
  'travels',
  'tours',
  'logistics',
  'pvt',
  'ltd',
  'llp',
  'inc',
  'corp',
  'co',
  'shop',
  'shoppe',
  'emporium',
  'jewellers',
  'garments',
  'textiles',
  'fashion',
  'collection',
  'collections',
  'supermarket',
  'hypermarket',
  'bazar',
  'bazaar',
  'kirana',
  'provision',
  'general',
  'agency',
  'agencies',
  'associates',
  'brothers',
  'sons',
  'studio',
  'salon',
  'spa',
  'fitness',
  'gym',
  'academy',
  'school',
  'college',
  'institute',
  'book',
  'books',
  'press',
  'india',
  'online',
  'digital',
  'pay',
  'payments',
  'swiggy',
  'zomato',
  'amazon',
  'flipkart',
  'myntra',
  'ajio',
  'meesho',
  'blinkit',
  'zepto',
  'instamart',
  'bigbasket',
  'uber',
  'ola',
  'rapido',
  'irctc',
  'makemytrip',
  'redbus',
  'bookmyshow',
  'netflix',
  'hotstar',
  'spotify',
  'airtel',
  'jio',
  'vodafone',
  'vi',
  'bsnl',
  'tata',
  'reliance',
  'dmart',
  'apollo',
  'medplus',
  'nykaa',
  'lenskart',
  'decathlon',
  'starbucks',
  'dominos',
  'mcdonalds',
  'kfc',
  'pizzahut',
  'subway',
  'haldiram',
  'bikanervala',
  'bajaj',
  'hdfc',
  'icici',
  'sbi',
  'axis',
  'kotak',
  'paytm',
  'phonepe',
  'gpay',
  'cred',
]);

const HONORIFIC_PREFIXES = /^(shri|sri|smt|mr|mrs|ms|dr|miss|md|sk)\b/i;

/**
 * Heuristic to detect whether a counterparty name from a bank SMS
 * looks like an individual person rather than a business/merchant.
 *
 * Returns true when there are no business-type suffixes/keywords,
 * no digits or '&', and the name has 1-3 alphabetic name-like words.
 */
export function looksLikePersonName(rawName: string | null | undefined): boolean {
  if (!rawName) return false;
  const trimmed = rawName.trim();
  if (!trimmed || trimmed.length < 2) return false;

  // Business indicators: ampersand, digits, slashes, dots inside codes, @ (VPA)
  if (/[&0-9/@]/.test(trimmed)) return false;

  // All-uppercase single token >= 5 chars (e.g. "ZOMATO", "VMART") or short code
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 3) return false;

  // If any word is a known business keyword/suffix, it's a business
  for (const w of words) {
    const cleanWord = w.toLowerCase().replace(/[^a-z]/g, '');
    if (!cleanWord) return false;
    if (BUSINESS_KEYWORDS.has(cleanWord)) return false;
  }

  // "Shri Shri Balaji..." -> if 4+ words it already returned false;
  // if starts with "Shri" + business words, check length/alphabetic
  if (words.length === 1 && trimmed === trimmed.toUpperCase() && trimmed.length >= 4) {
    // Single all-caps token like "DMART" or "RELIANCE" is typically a merchant code
    return false;
  }

  // Every token should look like a name token (letters, optional trailing dot for initials)
  const allNameLike = words.every((w) => /^[A-Za-z][A-Za-z.'-]*$/.test(w));
  if (!allNameLike) return false;

  // Avoid flagging generic placeholders
  const joinedLower = trimmed.toLowerCase();
  if (
    joinedLower === 'unknown' ||
    joinedLower === 'merchant' ||
    joinedLower === 'upi' ||
    joinedLower === 'transfer' ||
    joinedLower === 'self' ||
    HONORIFIC_PREFIXES.test(words[0]) && words.length > 2
  ) {
    return false;
  }

  return true;
}
