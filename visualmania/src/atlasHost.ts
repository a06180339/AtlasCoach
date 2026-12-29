// Atlas supplies display preferences through the iframe URL.
const query = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const lang = query.get('lang');
const theme = query.get('theme');

export const atlasLanguage = lang === 'zh' || lang === 'es' || lang === 'en' ? lang : null;
export const atlasTheme = theme === 'dark' || theme === 'light' ? theme : null;
