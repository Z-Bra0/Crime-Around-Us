// Share each local PNG between the sidebar and the map canvas.
const AtlasMapIcons = (() => {
  const assetDirectory = new URL("../icons/", document.currentScript.src);

  function create(onLoad) {
    const images = new Map();

    function image(id) {
      if (!images.has(id)) {
        const icon = new Image();
        icon.alt = "";
        icon.setAttribute("aria-hidden", "true");
        icon.addEventListener("load", onLoad, {once: true});
        icon.src = new URL(id + ".png", assetDirectory).href;
        images.set(id, icon);
      }
      return images.get(id);
    }

    function draw(ctx, id, x, y, size) {
      const icon = image(id);
      if (icon.complete && icon.naturalWidth > 0) {
        ctx.drawImage(icon, x - size / 2, y - size / 2, size, size);
      }
    }

    return {image, draw};
  }

  return {create};
})();
