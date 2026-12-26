const AtlasI18n = (() => {
  const catalogs = new Map();
  const storageKey = "atlas-language";
  const listeners = new Set();
  const reportTermLocales = ["es", "zh-CN"];
  let reportTerms;
  let language = "en";
  let numberFormat;
  let compactFormat;
  let dateFormat;

  function register(locale, messages) {
    catalogs.set(locale, messages);
  }

  function registerReportTerms(terms) {
    reportTerms = terms;
  }

  function reportTerm(field, value) {
    if (!value?.trim() || /^(?:\(null\)|null)$/i.test(value.trim())) return "";
    const translations = reportTerms?.[field];
    const key = value.trim();
    if (!translations || !Object.hasOwn(translations, key)) return value;
    return translations[key][reportTermLocales.indexOf(language)] ?? value;
  }

  function t(key, fields = {}) {
    const template = catalogs.get(language)?.[key] ?? catalogs.get("en")?.[key] ?? key;
    return template.replace(/\{(\w+)\}/g, (match, name) => fields[name] ?? match);
  }

  function translate(root) {
    for (const [dataKey, attribute] of [
      ["i18n", null], ["i18nAria", "aria-label"], ["i18nTitle", "title"], ["i18nPlaceholder", "placeholder"],
    ]) {
      const selector = "[data-" + dataKey.replace(/[A-Z]/g, letter => "-" + letter.toLowerCase()) + "]";
      for (const element of root.querySelectorAll(selector)) {
        const fields = element.dataset.radius ? {radius: element.dataset.radius} : {};
        const message = t(element.dataset[dataKey], fields);
        if (attribute) element.setAttribute(attribute, message);
        else element.textContent = message;
      }
    }
  }

  function apply(locale) {
    language = catalogs.has(locale) ? locale : "en";
    document.documentElement.lang = language;
    numberFormat = new Intl.NumberFormat(language);
    compactFormat = new Intl.NumberFormat(language, {notation: "compact", maximumFractionDigits: 1});
    dateFormat = new Intl.DateTimeFormat(language, {dateStyle: "medium", timeZone: "UTC"});
    translate(document);
    listeners.forEach(listener => listener());
  }

  function initialize(select) {
    let saved;
    try { saved = localStorage.getItem(storageKey); } catch {}
    apply(saved);
    select.value = language;
    select.addEventListener("change", () => {
      apply(select.value);
      try { localStorage.setItem(storageKey, language); } catch {}
    });
  }

  return {
    register, registerReportTerms, reportTerm, initialize, t, translate,
    onChange: listener => listeners.add(listener),
    number: value => numberFormat.format(value),
    compact: value => compactFormat.format(value),
    date: value => dateFormat.format(new Date(value + "T00:00:00Z")),
  };
})();
