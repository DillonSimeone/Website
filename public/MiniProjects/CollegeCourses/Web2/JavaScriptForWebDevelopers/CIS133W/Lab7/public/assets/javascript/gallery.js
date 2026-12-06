import { fetchItems } from "./database.js";

async function initGallery() {
  const galleryContainer = document.querySelector("#galleryContainer");
  if (!galleryContainer) return;

  try {
    const onions = await fetchItems();
    for (const onion of onions) {
      const thumbnailHtml = `<a class="onion-card" href="item.html?id=${onion._id}">` +
        `<div class="thumbnail-wrapper">` +
        `<img class="onion-thumb" src="${onion.thumbnailUrl}" alt="${onion.name}">` +
        `</div>` +
        `<span class="onion-caption">${onion.name}</span>` +
        `</a>`;
      galleryContainer.innerHTML += thumbnailHtml;
    }
  } catch (err) {
    console.error(err);
  }
}

document.addEventListener("DOMContentLoaded", initGallery);
