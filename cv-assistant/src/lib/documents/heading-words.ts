import type { SectionId } from "./types";

// Section names in other languages come from this table, never from a model, so a heading cannot carry a claim or a mistranslation.
const ORDER: SectionId[] = ["summary", "experience", "projects", "education", "skills", "languages"];
const WORDS: Record<string, { names: string[]; words: string[] }> = {
  es: { names: ["spanish", "español"], words: ["Perfil", "Experiencia", "Proyectos", "Formación", "Competencias", "Idiomas"] },
  fr: { names: ["french", "français"], words: ["Profil", "Expérience", "Projets", "Formation", "Compétences", "Langues"] },
  de: { names: ["german", "deutsch"], words: ["Profil", "Berufserfahrung", "Projekte", "Ausbildung", "Kenntnisse", "Sprachen"] },
  it: { names: ["italian", "italiano"], words: ["Profilo", "Esperienza", "Progetti", "Istruzione", "Competenze", "Lingue"] },
  pt: { names: ["portuguese", "português"], words: ["Perfil", "Experiência", "Projetos", "Formação", "Competências", "Idiomas"] },
  nl: { names: ["dutch", "nederlands"], words: ["Profiel", "Werkervaring", "Projecten", "Opleiding", "Vaardigheden", "Talen"] },
  pl: { names: ["polish", "polski"], words: ["Profil", "Doświadczenie", "Projekty", "Wykształcenie", "Umiejętności", "Języki"] },
  sv: { names: ["swedish", "svenska"], words: ["Profil", "Arbetslivserfarenhet", "Projekt", "Utbildning", "Kompetenser", "Språk"] },
  da: { names: ["danish", "dansk"], words: ["Profil", "Erhvervserfaring", "Projekter", "Uddannelse", "Kompetencer", "Sprog"] },
  no: { names: ["norwegian", "norsk"], words: ["Profil", "Arbeidserfaring", "Prosjekter", "Utdanning", "Ferdigheter", "Språk"] },
  fi: { names: ["finnish", "suomi"], words: ["Profiili", "Työkokemus", "Projektit", "Koulutus", "Taidot", "Kielet"] },
  cs: { names: ["czech", "čeština"], words: ["Profil", "Pracovní zkušenosti", "Projekty", "Vzdělání", "Dovednosti", "Jazyky"] },
  hu: { names: ["hungarian", "magyar"], words: ["Profil", "Munkatapasztalat", "Projektek", "Tanulmányok", "Készségek", "Nyelvek"] },
  ro: { names: ["romanian", "română"], words: ["Profil", "Experiență", "Proiecte", "Educație", "Competențe", "Limbi"] },
  hr: { names: ["croatian", "hrvatski"], words: ["Profil", "Radno iskustvo", "Projekti", "Obrazovanje", "Vještine", "Jezici"] },
  tr: { names: ["turkish", "türkçe"], words: ["Profil", "Deneyim", "Projeler", "Eğitim", "Beceriler", "Diller"] },
  id: { names: ["indonesian"], words: ["Profil", "Pengalaman", "Proyek", "Pendidikan", "Keahlian", "Bahasa"] },
  vi: { names: ["vietnamese", "tiếng việt"], words: ["Giới thiệu", "Kinh nghiệm", "Dự án", "Học vấn", "Kỹ năng", "Ngôn ngữ"] },
};

export function headingLanguage(value: unknown): string | undefined {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  return Object.keys(WORDS).find((code) => code === text || WORDS[code].names.includes(text));
}
export const headingWord = (language: string, id: SectionId): string => WORDS[language].words[ORDER.indexOf(id)];
/** The language a sentence about section names mentions. */
export const languageNamed = (text: string): string | undefined => Object.keys(WORDS).find((code) => WORDS[code].names.some((name) => text.toLowerCase().includes(name)));
export const HEADING_LANGUAGES = Object.values(WORDS).map(({ names }) => names[0].replace(/^./, (char) => char.toUpperCase()));
