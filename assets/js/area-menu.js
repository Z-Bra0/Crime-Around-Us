// The area control follows the map; its options only request a change of view.
const AtlasAreaMenu = (() => {
  function create(root, areas, nameOf, onChoose) {
    const toggle = root.querySelector("#area-toggle");
    const current = root.querySelector("#area-current");
    const currentLogo = current.querySelector("img");
    const options = root.querySelector("#area-options");

    function setOpen(open) {
      options.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
    }

    function createOption(area) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "area-option";
      const mark = document.createElement("span");
      mark.className = "area-mark";
      if (area) {
        const logo = document.createElement("img");
        logo.src = area.logo;
        mark.append(logo);
      }
      button.append(mark);
      button.addEventListener("click", () => {
        setOpen(false);
        toggle.focus();
        if (area) onChoose(area);
      });
      options.append(button);
      return {button, mark};
    }

    const entries = areas.map(createOption);
    const district = createOption();
    district.button.hidden = true;

    function update(area) {
      root.hidden = !area;
      if (!area) {
        setOpen(false);
        return;
      }
      const name = nameOf(area);
      const logo = area.logo;
      if (logo) {
        if (currentLogo.getAttribute("src") !== logo) currentLogo.src = logo;
        currentLogo.alt = name;
        if (currentLogo.parentNode !== current) current.replaceChildren(currentLogo);
      } else {
        current.textContent = name;
      }
      toggle.title = name;

      for (const [index, {button, mark}] of entries.entries()) {
        mark.firstElementChild.alt = nameOf(areas[index]);
        if (areas[index] === area) button.setAttribute("aria-current", "true");
        else button.removeAttribute("aria-current");
      }
      if (logo && document.activeElement === district.button) toggle.focus();
      district.button.hidden = Boolean(logo);
      if (!logo) {
        district.mark.textContent = name;
        district.button.setAttribute("aria-current", "true");
      } else {
        district.button.removeAttribute("aria-current");
      }
    }

    toggle.addEventListener("click", () => setOpen(options.hidden));
    root.addEventListener("focusout", event => {
      if (!root.contains(event.relatedTarget)) setOpen(false);
    });
    document.addEventListener("pointerdown", event => {
      if (!options.hidden && !root.contains(event.target)) setOpen(false);
    });

    root.addEventListener("keydown", event => {
      if (event.key === "Escape" && !options.hidden) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        toggle.focus();
      } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        setOpen(true);
        const buttons = [...options.querySelectorAll("button:not([hidden])")];
        const focused = buttons.indexOf(document.activeElement);
        const selected = buttons.findIndex(button => button.hasAttribute("aria-current"));
        let next;
        if (event.key === "Home") next = 0;
        else if (event.key === "End") next = buttons.length - 1;
        else if (focused === -1) next = Math.max(0, selected);
        else next = (focused + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next].focus();
      }
    });

    return {update};
  }

  return {create};
})();
