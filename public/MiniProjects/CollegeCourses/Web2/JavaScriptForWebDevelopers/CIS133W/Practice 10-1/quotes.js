const STORAGE_KEY = "quotes";

const quoteForm = document.getElementById("quote-form");
const quoteInput = document.getElementById("quote");
const authorInput = document.getElementById("author");
const quoteList = document.getElementById("quote-list");
const clearButton = document.getElementById("clear-button");

function getQuotes() {
  return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
}

function saveQuotes(quotes) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(quotes));
}

function renderQuotes() {
  quoteList.innerHTML = "";
  const quotes = getQuotes();

  quotes.forEach(({ text, author }) => {
    const li = document.createElement("li");
    li.className = "list-group-item";
    li.textContent = `"${text}" - ${author}`;
    quoteList.appendChild(li);
  });
}

function addQuote(event) {
  event.preventDefault();

  const text = quoteInput.value.trim();
  const author = authorInput.value.trim();

  if (text.length === 0 || author.length === 0) {
    return;
  }

  const quotes = getQuotes();
  quotes.push({ text, author });
  saveQuotes(quotes);
  renderQuotes();
  quoteForm.reset();
  quoteInput.focus();
}

function clearQuotes() {
  localStorage.removeItem(STORAGE_KEY);
  renderQuotes();
}

document.addEventListener("DOMContentLoaded", () => {
  renderQuotes();
  quoteForm.addEventListener("submit", addQuote);
  clearButton.addEventListener("click", clearQuotes);
});
