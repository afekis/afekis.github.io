// Prezentatsiya shablonlari (40 ta) — Gamma uslubida: fon + karta + shriftlar + rasm uslubi
// [id, nomi, toifa, fon1, fon2, karta, matn, aksent, sarlavha shrifti, rasm uslubi, rejim]
const RAW = [
  ["aurora", "Aurora", "Zamonaviy", "#0B1020", "#1B2A4A", "rgba(255,255,255,.06)", "#EEF2FF", "#7DD3FC", "Lexend", "cinematic night aurora, deep blue tones", "glass"],
  ["forest", "O‘rmon", "Tabiat", "#0E1A12", "#1E3A27", "rgba(255,255,255,.07)", "#ECF5EE", "#6EE7A8", "Fraunces", "lush green forest, natural light, misty", "glass"],
  ["afeks", "AFEKS", "Brend", "#0B0F0D", "#10261A", "rgba(255,255,255,.05)", "#ECF2EE", "#2BD563", "Lexend", "modern minimal tech, green accents, soft light", "glass"],
  ["paper", "Qog‘oz", "Klassik", "#F6F1E7", "#EDE4D3", "#FFFDF8", "#2B2418", "#B45309", "Newsreader", "warm editorial photography, film grain", "card"],
  ["ocean", "Okean", "Tabiat", "#06202B", "#0B4150", "rgba(255,255,255,.07)", "#E6FAFF", "#38BDF8", "Sora", "turquoise ocean waves, aerial view", "glass"],
  ["sunset", "Quyosh botishi", "Tabiat", "#2A0F1F", "#5B2333", "rgba(255,255,255,.07)", "#FFF1EC", "#FB923C", "Playfair Display", "golden hour sunset landscape, warm tones", "glass"],
  ["minimal", "Minimal oq", "Biznes", "#FFFFFF", "#F3F4F6", "#FFFFFF", "#111827", "#2563EB", "Inter", "clean minimal studio photo, white background", "card"],
  ["corporate", "Korporativ", "Biznes", "#F5F7FB", "#E6ECF5", "#FFFFFF", "#0F172A", "#1D4ED8", "Manrope", "modern office, professional business photography", "card"],
  ["startup", "Startap", "Biznes", "#0A0A0F", "#1A1530", "rgba(255,255,255,.06)", "#F5F3FF", "#A78BFA", "Space Grotesk", "futuristic startup workspace, neon purple light", "glass"],
  ["desert", "Sahro", "Tabiat", "#F4E6CF", "#E8CFA6", "#FFF8EC", "#3B2A16", "#C2410C", "DM Serif Display", "desert dunes, warm sand, soft sunlight", "card"],
  ["samarqand", "Samarqand", "Madaniyat", "#0C2340", "#163E6B", "rgba(255,255,255,.07)", "#F0F7FF", "#38BDF8", "Playfair Display", "Samarkand turquoise tiles, islamic architecture details", "glass"],
  ["silk", "Ipak yo‘li", "Madaniyat", "#3A1B10", "#6B3420", "rgba(255,255,255,.07)", "#FFF3E8", "#F59E0B", "Fraunces", "silk road caravan, ancient bazaar, warm light", "glass"],
  ["science", "Ilmiy", "Ta’lim", "#F8FAFC", "#E2E8F0", "#FFFFFF", "#0F172A", "#0E7490", "Inter", "scientific laboratory, clean infographic style", "card"],
  ["school", "Maktab", "Ta’lim", "#FFFBEB", "#FEF3C7", "#FFFFFF", "#1F2937", "#D97706", "Lexend", "bright classroom, colorful educational illustration", "card"],
  ["chalk", "Bo‘r doska", "Ta’lim", "#1F2A24", "#2E3B33", "rgba(255,255,255,.05)", "#F1F5F1", "#FDE68A", "Newsreader", "chalkboard texture, hand-drawn style", "glass"],
  ["medical", "Tibbiyot", "Soha", "#F0FDFA", "#CCFBF1", "#FFFFFF", "#134E4A", "#0D9488", "Manrope", "modern hospital, healthcare, clean bright light", "card"],
  ["finance", "Moliya", "Soha", "#0B1220", "#13203A", "rgba(255,255,255,.06)", "#E6EEFF", "#22C55E", "Manrope", "financial district skyline, charts, night", "glass"],
  ["tech", "Texnologiya", "Soha", "#050816", "#0E1638", "rgba(255,255,255,.05)", "#E0E7FF", "#22D3EE", "Space Grotesk", "circuit boards, futuristic technology, cyan glow", "glass"],
  ["ai", "Sun’iy intellekt", "Soha", "#07070B", "#1B1033", "rgba(255,255,255,.05)", "#F3E8FF", "#E879F9", "Sora", "abstract neural network, glowing particles, 3D", "glass"],
  ["eco", "Ekologiya", "Tabiat", "#ECFDF5", "#D1FAE5", "#FFFFFF", "#064E3B", "#059669", "Lexend", "green leaves, sustainable nature, sunlight", "card"],
  ["mountain", "Tog‘lar", "Tabiat", "#0F172A", "#334155", "rgba(255,255,255,.07)", "#F1F5F9", "#F8FAFC", "DM Serif Display", "majestic snowy mountains, dramatic clouds", "glass"],
  ["lavender", "Lavanda", "Yumshoq", "#F5F3FF", "#EDE9FE", "#FFFFFF", "#2E1065", "#7C3AED", "Fraunces", "lavender field, soft pastel light", "card"],
  ["peach", "Shaftoli", "Yumshoq", "#FFF4EE", "#FFE4D6", "#FFFFFF", "#431407", "#EA580C", "Sora", "soft peach pastel, dreamy light", "card"],
  ["mint", "Yalpiz", "Yumshoq", "#F0FDF9", "#CCFBEF", "#FFFFFF", "#064E3B", "#10B981", "Manrope", "fresh mint pastel, airy minimal", "card"],
  ["noir", "Noir", "Premium", "#000000", "#111111", "rgba(255,255,255,.05)", "#FAFAFA", "#E5E5E5", "Playfair Display", "black and white high contrast photography", "glass"],
  ["gold", "Oltin", "Premium", "#0F0C08", "#2A2114", "rgba(255,255,255,.05)", "#FFF8E7", "#D4A853", "DM Serif Display", "luxury gold and black, elegant", "glass"],
  ["marble", "Marmar", "Premium", "#F7F7F5", "#E7E5E4", "#FFFFFF", "#1C1917", "#A16207", "Playfair Display", "white marble texture, luxury interior", "card"],
  ["retro", "Retro", "Ijodiy", "#FFF1D6", "#FFD7A8", "#FFFAF0", "#3D1F00", "#E11D48", "DM Serif Display", "retro 70s poster style, warm film", "card"],
  ["pop", "Pop-art", "Ijodiy", "#FFE600", "#FFB800", "#FFFFFF", "#111111", "#E11D48", "Space Grotesk", "bold pop art colors, playful", "card"],
  ["neon", "Neon", "Ijodiy", "#09000F", "#22003A", "rgba(255,255,255,.05)", "#FDF4FF", "#F472B6", "Sora", "neon city lights at night, cyberpunk", "glass"],
  ["watercolor", "Akvarel", "Ijodiy", "#FDFBF7", "#F1ECE2", "#FFFFFF", "#29303A", "#3B82F6", "Fraunces", "soft watercolor painting, artistic", "card"],
  ["sport", "Sport", "Soha", "#0B0B0B", "#1F1F1F", "rgba(255,255,255,.06)", "#FFFFFF", "#F97316", "Space Grotesk", "dynamic sports action photography", "glass"],
  ["food", "Oshxona", "Soha", "#1C130C", "#3A2716", "rgba(255,255,255,.06)", "#FFF7ED", "#F59E0B", "Fraunces", "gourmet food photography, warm moody light", "glass"],
  ["travel", "Sayohat", "Soha", "#E0F2FE", "#BAE6FD", "#FFFFFF", "#0C4A6E", "#0284C7", "Lexend", "beautiful travel destination, bright daylight", "card"],
  ["history", "Tarix", "Ta’lim", "#2B1D12", "#4A3221", "rgba(255,255,255,.06)", "#FBF3E6", "#D6A66B", "Newsreader", "ancient history, old manuscripts, museum light", "glass"],
  ["space", "Kosmos", "Ta’lim", "#02030A", "#0B1030", "rgba(255,255,255,.05)", "#E8ECFF", "#93C5FD", "Space Grotesk", "deep space nebula, planets, stars", "glass"],
  ["kids", "Bolalar", "Ta’lim", "#FEF9C3", "#FDE68A", "#FFFFFF", "#1E293B", "#EC4899", "Lexend", "cute colorful children illustration, cheerful", "card"],
  ["architecture", "Arxitektura", "Soha", "#E7E5E4", "#D6D3D1", "#FAFAF9", "#1C1917", "#57534E", "Manrope", "modern architecture, concrete and glass, minimal", "card"],
  ["fashion", "Moda", "Ijodiy", "#F5EDE8", "#E8D8CE", "#FFFFFF", "#2A1A14", "#9F1239", "Playfair Display", "high fashion editorial photography", "card"],
  ["dawn", "Tong", "Zamonaviy", "#FDF2F8", "#E0E7FF", "rgba(255,255,255,.75)", "#1E1B4B", "#6366F1", "Sora", "soft dawn sky gradient, calm", "card"],
];

export const TEMPLATES = RAW.map(([id, name, cat, bg1, bg2, card, fg, accent, font, photo, mode]) => ({
  id, name, cat, bg1, bg2, card, fg, accent, font, photo, mode,
  dark: parseInt(bg1.slice(1, 3), 16) < 90,
}));
export const tplById = (id) => TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[2];
export const FONT_URL = "https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=DM+Serif+Display&family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Sora:wght@500;600;700&family=Manrope:wght@500;600;700;800&family=Space+Grotesk:wght@500;600;700&display=swap";

let fontsLoaded = false;
export function loadTemplateFonts() {
  if (fontsLoaded) return;
  fontsLoaded = true;
  const l = document.createElement("link");
  l.rel = "stylesheet"; l.href = FONT_URL;
  document.head.append(l);
}

/** Slayd foni: tabiiy yumshoq gradient + nozik nur */
export function tplBackground(t) {
  return `radial-gradient(120% 90% at 85% 10%, ${t.bg2} 0%, transparent 60%), radial-gradient(90% 80% at 0% 100%, ${t.bg2}99 0%, transparent 55%), ${t.bg1}`;
}
