// Errores para la persona (es/en, con qué hacer). El servidor elige el idioma al responder.
export type Lang2 = 'es' | 'en';

export class UserError extends Error {
  es: string;
  en: string;
  code: string;
  constructor(es: string, en: string, code = 'error') {
    super(es);
    this.es = es;
    this.en = en;
    this.code = code;
  }
  text(lang: Lang2): string {
    return lang === 'en' ? this.en : this.es;
  }
}

export const pick = (lang: Lang2 | undefined, es: string, en: string): string => (lang === 'en' ? en : es);
