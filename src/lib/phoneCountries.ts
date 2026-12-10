// Liste des pays supportés pour la validation des numéros de téléphone
// Longueurs nationales = nombre de chiffres SANS l'indicatif international

export interface PhoneCountry {
  code: string; // ISO alpha-2
  name: string;
  dial: string; // ex: "+225"
  flag: string; // emoji
  lengths: number[]; // longueurs nationales valides
  example: string; // exemple national
  /** Préfixes nationaux valides (ex: ["01","05","07"] pour la Côte d'Ivoire) */
  prefixes?: string[];
}

export const PHONE_COUNTRIES: PhoneCountry[] = [
  { code: "CI", name: "Côte d'Ivoire", dial: "+225", flag: "🇨🇮", lengths: [10], example: "07 00 00 00 00", prefixes: ["01", "05", "07"] },
  { code: "BF", name: "Burkina Faso", dial: "+226", flag: "🇧🇫", lengths: [8], example: "70 00 00 00" },
  { code: "BJ", name: "Bénin", dial: "+229", flag: "🇧🇯", lengths: [8, 10], example: "01 90 00 00 00" },
  { code: "TG", name: "Togo", dial: "+228", flag: "🇹🇬", lengths: [8], example: "90 00 00 00" },
  { code: "ML", name: "Mali", dial: "+223", flag: "🇲🇱", lengths: [8], example: "65 00 00 00" },
  { code: "NE", name: "Niger", dial: "+227", flag: "🇳🇪", lengths: [8], example: "90 00 00 00" },
  { code: "SN", name: "Sénégal", dial: "+221", flag: "🇸🇳", lengths: [9], example: "70 000 00 00" },
  { code: "GN", name: "Guinée", dial: "+224", flag: "🇬🇳", lengths: [9], example: "620 00 00 00" },
  { code: "MR", name: "Mauritanie", dial: "+222", flag: "🇲🇷", lengths: [8], example: "22 00 00 00" },
  { code: "CM", name: "Cameroun", dial: "+237", flag: "🇨🇲", lengths: [9], example: "6 70 00 00 00" },
  { code: "GA", name: "Gabon", dial: "+241", flag: "🇬🇦", lengths: [8, 9], example: "06 00 00 00" },
  { code: "CG", name: "Congo", dial: "+242", flag: "🇨🇬", lengths: [9], example: "06 000 00 00" },
  { code: "CD", name: "RD Congo", dial: "+243", flag: "🇨🇩", lengths: [9], example: "81 000 00 00" },
  { code: "TD", name: "Tchad", dial: "+235", flag: "🇹🇩", lengths: [8], example: "60 00 00 00" },
  { code: "CF", name: "Centrafrique", dial: "+236", flag: "🇨🇫", lengths: [8], example: "70 00 00 00" },
  { code: "MA", name: "Maroc", dial: "+212", flag: "🇲🇦", lengths: [9], example: "6 12 34 56 78" },
  { code: "DZ", name: "Algérie", dial: "+213", flag: "🇩🇿", lengths: [9], example: "5 12 34 56 78" },
  { code: "TN", name: "Tunisie", dial: "+216", flag: "🇹🇳", lengths: [8], example: "20 000 000" },
  { code: "FR", name: "France", dial: "+33", flag: "🇫🇷", lengths: [9], example: "6 12 34 56 78" },
  { code: "BE", name: "Belgique", dial: "+32", flag: "🇧🇪", lengths: [9], example: "4 70 12 34 56" },
  { code: "CA", name: "Canada", dial: "+1", flag: "🇨🇦", lengths: [10], example: "514 000 0000" },
  { code: "US", name: "États-Unis", dial: "+1", flag: "🇺🇸", lengths: [10], example: "212 000 0000" },
  // Afrique (autres)
  { code: "GM", name: "Gambie", dial: "+220", flag: "🇬🇲", lengths: [7], example: "301 2345" },
  { code: "LR", name: "Libéria", dial: "+231", flag: "🇱🇷", lengths: [7, 8, 9], example: "77 000 0000" },
  { code: "SL", name: "Sierra Leone", dial: "+232", flag: "🇸🇱", lengths: [8], example: "76 000 000" },
  { code: "GH", name: "Ghana", dial: "+233", flag: "🇬🇭", lengths: [9, 10], example: "24 000 0000" },
  { code: "NG", name: "Nigéria", dial: "+234", flag: "🇳🇬", lengths: [10, 11], example: "802 000 0000" },
  { code: "GQ", name: "Guinée équatoriale", dial: "+240", flag: "🇬🇶", lengths: [9], example: "222 000 000" },
  { code: "CV", name: "Cap-Vert", dial: "+238", flag: "🇨🇻", lengths: [7], example: "991 00 00" },
  { code: "GW", name: "Guinée-Bissau", dial: "+245", flag: "🇬🇼", lengths: [7, 9], example: "955 000 000" },
  { code: "AO", name: "Angola", dial: "+244", flag: "🇦🇴", lengths: [9], example: "923 000 000" },
  { code: "BI", name: "Burundi", dial: "+257", flag: "🇧🇮", lengths: [8], example: "79 000 000" },
  { code: "RW", name: "Rwanda", dial: "+250", flag: "🇷🇼", lengths: [9], example: "78 000 0000" },
  { code: "ET", name: "Éthiopie", dial: "+251", flag: "🇪🇹", lengths: [9], example: "91 000 0000" },
  { code: "KE", name: "Kenya", dial: "+254", flag: "🇰🇪", lengths: [9], example: "712 000 000" },
  { code: "TZ", name: "Tanzanie", dial: "+255", flag: "🇹🇿", lengths: [9], example: "712 000 000" },
  { code: "UG", name: "Ouganda", dial: "+256", flag: "🇺🇬", lengths: [9], example: "712 000 000" },
  { code: "DJ", name: "Djibouti", dial: "+253", flag: "🇩🇯", lengths: [8], example: "77 00 00 00" },
  { code: "KM", name: "Comores", dial: "+269", flag: "🇰🇲", lengths: [7], example: "321 00 00" },
  { code: "MG", name: "Madagascar", dial: "+261", flag: "🇲🇬", lengths: [9], example: "32 00 000 00" },
  { code: "MU", name: "Maurice", dial: "+230", flag: "🇲🇺", lengths: [8], example: "5 250 0000" },
  { code: "MZ", name: "Mozambique", dial: "+258", flag: "🇲🇿", lengths: [9], example: "84 000 0000" },
  { code: "ZM", name: "Zambie", dial: "+260", flag: "🇿🇲", lengths: [9], example: "95 000 0000" },
  { code: "ZW", name: "Zimbabwe", dial: "+263", flag: "🇿🇼", lengths: [9], example: "71 000 0000" },
  { code: "NA", name: "Namibie", dial: "+264", flag: "🇳🇦", lengths: [9], example: "81 000 0000" },
  { code: "BW", name: "Botswana", dial: "+267", flag: "🇧🇼", lengths: [8], example: "71 000 000" },
  { code: "ZA", name: "Afrique du Sud", dial: "+27", flag: "🇿🇦", lengths: [9], example: "71 000 0000" },
  { code: "EG", name: "Égypte", dial: "+20", flag: "🇪🇬", lengths: [10], example: "100 000 0000" },
  { code: "LY", name: "Libye", dial: "+218", flag: "🇱🇾", lengths: [9], example: "91 000 0000" },
  { code: "SD", name: "Soudan", dial: "+249", flag: "🇸🇩", lengths: [9], example: "91 000 0000" },
  // Europe
  { code: "GB", name: "Royaume-Uni", dial: "+44", flag: "🇬🇧", lengths: [10], example: "7400 000000" },
  { code: "DE", name: "Allemagne", dial: "+49", flag: "🇩🇪", lengths: [10, 11], example: "151 00000000" },
  { code: "ES", name: "Espagne", dial: "+34", flag: "🇪🇸", lengths: [9], example: "612 000 000" },
  { code: "IT", name: "Italie", dial: "+39", flag: "🇮🇹", lengths: [9, 10], example: "312 000 0000" },
  { code: "PT", name: "Portugal", dial: "+351", flag: "🇵🇹", lengths: [9], example: "912 000 000" },
  { code: "CH", name: "Suisse", dial: "+41", flag: "🇨🇭", lengths: [9], example: "78 000 00 00" },
  { code: "LU", name: "Luxembourg", dial: "+352", flag: "🇱🇺", lengths: [8, 9], example: "621 000 000" },
  { code: "NL", name: "Pays-Bas", dial: "+31", flag: "🇳🇱", lengths: [9], example: "6 12 34 56 78" },
  { code: "IE", name: "Irlande", dial: "+353", flag: "🇮🇪", lengths: [9], example: "85 000 0000" },
  { code: "AT", name: "Autriche", dial: "+43", flag: "🇦🇹", lengths: [10, 11], example: "664 000 0000" },
  { code: "SE", name: "Suède", dial: "+46", flag: "🇸🇪", lengths: [9], example: "70 000 00 00" },
  { code: "NO", name: "Norvège", dial: "+47", flag: "🇳🇴", lengths: [8], example: "400 00 000" },
  { code: "DK", name: "Danemark", dial: "+45", flag: "🇩🇰", lengths: [8], example: "20 00 00 00" },
  { code: "FI", name: "Finlande", dial: "+358", flag: "🇫🇮", lengths: [9, 10], example: "41 000 0000" },
  { code: "PL", name: "Pologne", dial: "+48", flag: "🇵🇱", lengths: [9], example: "512 000 000" },
  { code: "RO", name: "Roumanie", dial: "+40", flag: "🇷🇴", lengths: [9], example: "712 000 000" },
  { code: "GR", name: "Grèce", dial: "+30", flag: "🇬🇷", lengths: [10], example: "691 000 0000" },
  { code: "TR", name: "Turquie", dial: "+90", flag: "🇹🇷", lengths: [10], example: "501 000 0000" },
  { code: "RU", name: "Russie", dial: "+7", flag: "🇷🇺", lengths: [10], example: "912 000 0000" },
  { code: "UA", name: "Ukraine", dial: "+380", flag: "🇺🇦", lengths: [9], example: "50 000 0000" },
  // Moyen-Orient
  { code: "AE", name: "Émirats arabes unis", dial: "+971", flag: "🇦🇪", lengths: [9], example: "50 000 0000" },
  { code: "SA", name: "Arabie saoudite", dial: "+966", flag: "🇸🇦", lengths: [9], example: "50 000 0000" },
  { code: "QA", name: "Qatar", dial: "+974", flag: "🇶🇦", lengths: [8], example: "3300 0000" },
  { code: "KW", name: "Koweït", dial: "+965", flag: "🇰🇼", lengths: [8], example: "500 00000" },
  { code: "LB", name: "Liban", dial: "+961", flag: "🇱🇧", lengths: [7, 8], example: "71 000 000" },
  // Amériques
  { code: "BR", name: "Brésil", dial: "+55", flag: "🇧🇷", lengths: [10, 11], example: "11 91234 5678" },
  { code: "MX", name: "Mexique", dial: "+52", flag: "🇲🇽", lengths: [10], example: "55 1234 5678" },
  { code: "HT", name: "Haïti", dial: "+509", flag: "🇭🇹", lengths: [8], example: "34 00 0000" },
  { code: "CO", name: "Colombie", dial: "+57", flag: "🇨🇴", lengths: [10], example: "300 000 0000" },
  { code: "AR", name: "Argentine", dial: "+54", flag: "🇦🇷", lengths: [10, 11], example: "11 1234 5678" },
  // Asie
  { code: "IN", name: "Inde", dial: "+91", flag: "🇮🇳", lengths: [10], example: "98000 00000" },
  { code: "CN", name: "Chine", dial: "+86", flag: "🇨🇳", lengths: [11], example: "131 0000 0000" },
  { code: "JP", name: "Japon", dial: "+81", flag: "🇯🇵", lengths: [10], example: "90 0000 0000" },
  { code: "LK", name: "Sri Lanka", dial: "+94", flag: "🇱🇰", lengths: [9], example: "71 000 0000" },
];

export const DEFAULT_COUNTRY: PhoneCountry =
  PHONE_COUNTRIES.find((c) => c.code === "CI") || PHONE_COUNTRIES[0];

/** Retire tout sauf les chiffres */
export const onlyDigits = (v: string) => (v || "").replace(/\D+/g, "");

/** Vérifie qu'un numéro national correspond aux longueurs autorisées pour ce pays */
export function isValidNationalNumber(national: string, country: PhoneCountry): boolean {
  const digits = onlyDigits(national);
  if (!country.lengths.includes(digits.length)) return false;
  if (country.prefixes && country.prefixes.length > 0) {
    return country.prefixes.some((p) => digits.startsWith(p));
  }
  return true;
}

/** Vérifie un numéro complet (E.164 ou +CCC + national) */
export function isValidFullPhone(full: string): boolean {
  if (!full) return false;
  const cleaned = full.trim().replace(/\s+/g, "");
  // Trouve le pays par indicatif (le plus long match en premier)
  const sorted = [...PHONE_COUNTRIES].sort((a, b) => b.dial.length - a.dial.length);
  for (const c of sorted) {
    if (cleaned.startsWith(c.dial)) {
      const national = cleaned.slice(c.dial.length);
      return isValidNationalNumber(national, c);
    }
  }
  return false;
}

/** Détecte le pays par défaut à partir d'un texte (nom de pays ou code) */
export function detectCountry(hint?: string | null): PhoneCountry {
  if (!hint) return DEFAULT_COUNTRY;
  const h = hint.toLowerCase().trim();
  const found = PHONE_COUNTRIES.find(
    (c) =>
      c.name.toLowerCase() === h ||
      c.code.toLowerCase() === h ||
      h.includes(c.name.toLowerCase())
  );
  return found || DEFAULT_COUNTRY;
}

/** Construit le numéro complet E.164-like */
export function buildFullPhone(country: PhoneCountry, national: string): string {
  const digits = onlyDigits(national);
  if (!digits) return "";
  return `${country.dial}${digits}`;
}

/** Décompose un numéro complet en pays + national */
export function parseFullPhone(full: string): { country: PhoneCountry; national: string } {
  if (!full) return { country: DEFAULT_COUNTRY, national: "" };
  const cleaned = full.trim().replace(/\s+/g, "");
  const sorted = [...PHONE_COUNTRIES].sort((a, b) => b.dial.length - a.dial.length);
  for (const c of sorted) {
    if (cleaned.startsWith(c.dial)) {
      return { country: c, national: cleaned.slice(c.dial.length) };
    }
  }
  return { country: DEFAULT_COUNTRY, national: onlyDigits(cleaned) };
}

/**
 * Normalise un numéro au format E.164 ("+225XXXXXXXXXX").
 * - Retire espaces, tirets, points, parenthèses
 * - Convertit "00CC..." en "+CC..."
 * - Si pas d'indicatif détecté, utilise le pays par défaut (ou hint fourni)
 * - Retourne "" si vide ou si la longueur nationale est invalide pour le pays détecté
 */
export function normalizeToE164(raw: string, defaultCountryHint?: string | null): string {
  if (!raw) return "";
  let s = String(raw).trim().replace(/[\s\-().]/g, "");
  if (!s) return "";
  if (s.startsWith("00")) s = "+" + s.slice(2);
  // Si commence par +, tenter de matcher un indicatif connu
  if (s.startsWith("+")) {
    const sorted = [...PHONE_COUNTRIES].sort((a, b) => b.dial.length - a.dial.length);
    for (const c of sorted) {
      if (s.startsWith(c.dial)) {
        const national = onlyDigits(s.slice(c.dial.length));
        if (!national) return "";
        if (!isValidNationalNumber(national, c)) return "";
        return `${c.dial}${national}`;
      }
    }
    // Indicatif inconnu : on garde tel quel en ne laissant que + et chiffres
    const digits = onlyDigits(s);
    return digits ? `+${digits}` : "";
  }
  // Pas de + : on suppose le pays par défaut
  const country = detectCountry(defaultCountryHint);
  const national = onlyDigits(s);
  if (!national) return "";
  if (!isValidNationalNumber(national, country)) return "";
  return `${country.dial}${national}`;
}