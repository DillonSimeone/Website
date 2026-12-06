import { fetchItem } from "./database.js";

async function loadItem() {
  const stage = document.querySelector("#itemStage");
  const params = new URLSearchParams(window.location.search);
  const id = params.get("id");

  if (!id) {
    stage.innerHTML = `<h1>Item Not Found</h1><p class="item-description">No item ID was provided.</p><div class="action-row"><a class="btn-open-app" href="index.html">&larr; Back to Gallery</a></div>`;
    return;
  }

  try {
    const item = await fetchItem(id);
    document.title = item.name;

    const appButton = item.appUrl
      ? `<a class="btn-open-app" href="${item.appUrl}">Launch Full Brewer App &rarr;</a>`
      : "";

    stage.innerHTML = `
      <img class="item-art" src="${item.thumbnailUrl}" alt="${item.name}">
      <h1>${item.name}</h1>
      <p class="item-description">${item.details || item.description}</p>
      <div class="action-row">
        <a class="btn-open-app" href="index.html">&larr; Back to Gallery</a>
        <a class="btn-open-app" href="search.html">Search Cultivars</a>
        ${appButton}
      </div>
    `;
  } catch (err) {
    console.error(err);
    stage.innerHTML = `<h1>Item Not Found</h1><p class="item-description">Could not load item details from the database.</p><div class="action-row"><a class="btn-open-app" href="index.html">&larr; Back to Gallery</a></div>`;
  }
}

document.addEventListener("DOMContentLoaded", loadItem);
