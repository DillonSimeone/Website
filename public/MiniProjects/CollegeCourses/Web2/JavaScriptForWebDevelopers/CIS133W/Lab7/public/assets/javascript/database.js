export async function fetchItems() {
  const response = await fetch("/api/items");
  if (!response.ok) {
    throw new Error(`Failed to fetch items: ${response.status}`);
  }
  return response.json();
}

export async function fetchItem(id) {
  const response = await fetch(`/api/items/${encodeURIComponent(id)}`);
  if (!response.ok) {
    throw new Error(`Failed to fetch item ${id}: ${response.status}`);
  }
  return response.json();
}
