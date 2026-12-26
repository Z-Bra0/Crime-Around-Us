// The left and right slots represent adjacent calendar months, even when missing.
const AtlasPeriodNavigation = (() => {
  const monthLabel = new Intl.DateTimeFormat("en", {month: "short", timeZone: "UTC"});
  const monthDate = month => new Date(month + "-01T00:00:00Z");

  function adjacent(month, direction) {
    const date = monthDate(month);
    date.setUTCMonth(date.getUTCMonth() + direction);
    return date.toISOString().slice(0, 7);
  }

  function create(root, year, status, months, current, onSelect) {
    const available = new Set(months);
    const heading = root.querySelector(".map-title");
    const newer = root.querySelectorAll('[data-month-direction="1"]');
    const older = root.querySelectorAll('[data-month-direction="-1"]');
    let loading = false;
    let failed = false;
    let queuedHistoryMonth;

    function render() {
      const {t} = AtlasI18n;
      const currentYear = current.slice(0, 4);
      const fullMonth = new Intl.DateTimeFormat(document.documentElement.lang, {
        month: "long", year: "numeric", timeZone: "UTC",
      });
      year.textContent = currentYear;
      heading.textContent = monthLabel.format(monthDate(current));
      heading.setAttribute("aria-label", fullMonth.format(monthDate(current)));

      for (const [buttons, direction, key] of [[newer, 1, "newerMonth"], [older, -1, "olderMonth"]]) {
        const target = adjacent(current, direction);
        const targetYear = target.slice(0, 4);
        for (const button of buttons) {
          if (button.classList.contains("month-option")) {
            button.textContent = targetYear === currentYear ? monthLabel.format(monthDate(target)) : targetYear;
          }
          button.disabled = !available.has(target);
          button.setAttribute("aria-label", t(key, {month: fullMonth.format(monthDate(target))}));
        }
      }

      status.hidden = !failed;
      status.textContent = failed ? t("monthLoadError") : "";
    }

    async function selectMonth(target, fromHistory = false) {
      if (!available.has(target)) return;
      if (loading) {
        if (fromHistory) queuedHistoryMonth = target;
        return;
      }
      if (target === current) return;
      loading = true;
      failed = false;
      status.hidden = true;
      root.setAttribute("aria-busy", "true");
      try {
        await onSelect(target);
        current = target;
        if (!fromHistory && !queuedHistoryMonth) AtlasMonthURL.write(current);
      } catch {
        failed = true;
        if (fromHistory && !queuedHistoryMonth) AtlasMonthURL.write(current, true);
      } finally {
        loading = false;
        root.removeAttribute("aria-busy");
        const active = document.activeElement;
        render();
        if (root.contains(active) && active.disabled) heading.focus();
        if (queuedHistoryMonth) {
          const next = queuedHistoryMonth;
          queuedHistoryMonth = null;
          selectMonth(next, true);
        }
      }
    }

    function move(direction) {
      selectMonth(adjacent(current, direction));
    }

    window.addEventListener("popstate", () => selectMonth(AtlasMonthURL.selected(months), true));
    for (const button of [...newer, ...older]) {
      button.addEventListener("click", () => move(Number(button.dataset.monthDirection)));
    }
    document.addEventListener("keydown", event => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      const inNavigation = root.contains(event.target);
      const isNewer = key === "q" || (inNavigation && key === "arrowleft");
      const isOlder = key === "e" || (inNavigation && key === "arrowright");
      if (!isNewer && !isOlder) return;
      if (document.querySelector("dialog[open]") ||
          (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]"))) return;
      event.preventDefault();
      if (!event.repeat) move(isNewer ? 1 : -1);
    });
    AtlasI18n.onChange(render);
    render();
  }

  return {create};
})();
