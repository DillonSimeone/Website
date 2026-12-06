import { fetchItems } from "./database.js";

const searchInput = document.querySelector("#searchTerm");
const searchBtn = document.querySelector("#searchBtn");
const clearBtn = document.querySelector("#clearBtn");
const resultsContainer = document.querySelector("#searchResults");

let onions = [];

const displayResults = (items) => {
  resultsContainer.innerHTML = "";

  if (items.length === 0) {
    const emptyMsg = document.createElement("p");
    emptyMsg.className = "noResults";
    emptyMsg.textContent = "No matching cultivars found.";
    resultsContainer.appendChild(emptyMsg);
    return;
  }

  const today = new Date();

  for (const item of items) {
    const itemUrl = `item.html?id=${item._id}`;

    const row = document.createElement("div");
    row.className = "resultItem";

    const thumbLink = document.createElement("a");
    thumbLink.href = itemUrl;
    const img = document.createElement("img");
    img.className = "resultThumb";
    img.src = item.thumbnailUrl;
    img.alt = item.name;
    thumbLink.appendChild(img);
    row.appendChild(thumbLink);

    const details = document.createElement("div");
    details.className = "resultDetails";

    const title = document.createElement("h3");
    title.textContent = item.name;
    details.appendChild(title);

    const desc = document.createElement("p");
    desc.textContent = item.description;
    details.appendChild(desc);

    const link = document.createElement("a");
    link.className = "resultLink";
    link.href = itemUrl;
    link.textContent = "View Cultivar Details \u2192";
    details.appendChild(link);

    row.appendChild(details);

    const modified = new Date(item.modifiedDate);
    const diffDays = Math.floor((today - modified) / (1000 * 60 * 60 * 24));

    let updatedMsg;
    if (diffDays > 364) {
      const years = Math.floor(diffDays / 365);
      updatedMsg = `Last updated ${years} ${years === 1 ? "year" : "years"} ago`;
    } else if (diffDays === 1) {
      updatedMsg = "Last updated 1 day ago";
    } else {
      updatedMsg = `Last updated ${diffDays} days ago`;
    }

    const dateCol = document.createElement("div");
    dateCol.className = "resultDate";
    dateCol.textContent = updatedMsg;
    row.appendChild(dateCol);

    resultsContainer.appendChild(row);
  }
};

async function initSearch() {
  try {
    onions = await fetchItems();
    displayResults(onions);
  } catch (err) {
    console.error(err);
    resultsContainer.innerHTML = `<p class="noResults">Failed to load cultivars from database.</p>`;
  }
}

searchBtn.addEventListener("click", () => {
  const term = searchInput.value.trim().toLowerCase();
  const filtered = onions.filter(
    (item) =>
      item.name.toLowerCase().includes(term) ||
      item.description.toLowerCase().includes(term)
  );
  displayResults(filtered);
});

clearBtn.addEventListener("click", () => {
  searchInput.value = "";
  displayResults(onions);
});

searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    searchBtn.click();
  }
});

document.addEventListener("DOMContentLoaded", initSearch);
