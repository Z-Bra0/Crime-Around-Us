// Render the map detail cards and keep their scroll state local to the panel.
const AtlasMapInfo = (() => {
  const {t, date, reportTerm} = AtlasI18n;
  function renderInfoDetail(container, {title, description, url, label = t("viewArticle"), report}, reportNews) {
    const heading = document.createElement("h3");
    heading.textContent = title;
    const text = document.createElement("p");
    text.textContent = description;
    container.replaceChildren(heading, text);
    let sourceRow = container;
    if (report) {
      sourceRow = document.createElement("p");
      sourceRow.className = "complaint-source-row";
      const number = document.createElement("span");
      number.textContent = t("reportNumber", {id: report[6]});
      sourceRow.append(number);
      container.append(sourceRow);
    }
    if (url) {
      const source = document.createElement("a");
      source.href = url;
      source.target = "_blank";
      source.rel = "noopener";
      source.textContent = report ? "NYPD" : label;
      if (report) {
        source.setAttribute("aria-label", label);
        source.title = label;
      }
      sourceRow.append(source);
    }
    if (report) {
      const articles = reportNews.reports[report[6]];
      if (articles?.length) renderNewsLinks(container, articles, reportNews.publishers);
    }
  }

  function renderNewsLinks(container, articles, publishers) {
    const list = document.createElement("ul");
    list.className = "complaint-news";
    list.setAttribute("aria-label", t("relatedNews"));
    for (const article of articles) {
      if (!article.title?.trim()) continue;
      let url;
      try {
        url = new URL(article.url);
      } catch {
        continue;
      }
      if (url.protocol !== "https:" && url.protocol !== "http:") continue;
      const publisher = publishers[article.publisher];
      const name = publisher?.name || url.hostname.replace(/^www\./, "");
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.className = "complaint-news-link";
      link.href = url.href;
      link.target = "_blank";
      link.rel = "noopener";
      link.setAttribute("aria-label", t("articleLink", {name, title: article.title}));
      const mark = document.createElement("span");
      mark.className = "complaint-news-mark";
      mark.setAttribute("aria-hidden", "true");
      mark.textContent = name.split(/\s+/).slice(0, 3).map(word => word[0]).join("").toUpperCase();
      if (publisher?.logo) {
        const logo = document.createElement("img");
        logo.alt = "";
        logo.src = publisher.logo;
        logo.addEventListener("error", () => logo.remove(), {once: true});
        mark.append(logo);
      }
      const title = document.createElement("span");
      title.textContent = article.title;
      link.append(mark, title);
      item.append(link);
      list.append(item);
    }
    if (list.childElementCount) container.append(list);
  }

  function create(container, data, reportNews) {
    const list = container.querySelector("#info-reports");
    const detail = container.querySelector("#info-detail");

    function complaintDetails(report) {
      const [offense, detail] = data.offenses[report[7]];
      const premise = data.premises[report[8]];
      const columns = ["cmplnt_num", "ofns_desc", "pd_desc", "boro_nm", "prem_typ_desc",
        "cmplnt_fr_dt", "cmplnt_fr_tm", "rpt_dt", "crm_atpt_cptd_cd", "law_cat_cd"];
      const query = `SELECT ${columns.map(field => "`" + field + "`").join(", ")} WHERE \`cmplnt_num\` = ${JSON.stringify(report[6])}`;
      const explorer = "https://data.cityofnewyork.us/Public-Safety/NYPD-Complaint-Data-Current-Year-To-Date-/5uac-w243/explore/query/";
      const url = explorer + encodeURIComponent(query) + "/page/filter";
      const incidentDate = date(report[4]);
      const description = [reportTerm("detail", detail), reportTerm("premise", premise),
        t("incidentTime", {date: incidentDate, time: report[9]}),
        t("reportedDate", {date: date(report[10])})]
        .filter(Boolean)
        .join("\n");
      const title = reportTerm("offense", offense) || t("unknownOffense");
      return {title, description, url, label: t("officialReport"), report};
    }

    let selection;

    function render({info, reports}, preserveScroll = false) {
      if (typeof info === "function") info = info();
      else if (info?.report && preserveScroll) info = complaintDetails(info.report);
      const scrollTop = preserveScroll ? (reports ? list : detail).scrollTop : 0;
      list.hidden = !reports;
      detail.hidden = !info;
      if (reports) {
        const cards = document.createDocumentFragment();
        for (const item of reports) {
          const card = document.createElement("li");
          renderInfoDetail(card, complaintDetails(item), reportNews);
          cards.append(card);
        }
        list.replaceChildren(cards);
        list.scrollTop = scrollTop;
        detail.replaceChildren();
      } else {
        list.replaceChildren();
        renderInfoDetail(detail, info, reportNews);
        detail.scrollTop = scrollTop;
      }
      container.toggleAttribute("data-complaint", Boolean(info?.report || reports));
      container.hidden = false;
    }

    function show(info, reports) {
      selection = {info, reports};
      render(selection);
    }

    function refresh() {
      if (selection) render(selection, true);
    }

    function close() {
      selection = null;
      list.replaceChildren();
      container.hidden = true;
    }

    return {complaintDetails, show, refresh, close};
  }

  return {create};
})();
