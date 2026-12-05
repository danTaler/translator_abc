'use strict';

const $ = (selector) => document.querySelector(selector);
const form = $('#word-form');
const input = $('#word-input');
const list = $('#word-list');
const message = $('#app-message');
const notes = $('#notes');
let db;
let selected = null;
const inFlight = new Set();

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('wordwell', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('words', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Database upgrade is blocked'));
  });
}

function readWords() {
  return new Promise((resolve, reject) => {
    const request = db.transaction('words').objectStore('words').getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function writeWord(word) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('words', 'readwrite');
    transaction.objectStore('words').put(word);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function updateWord(id, changes) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('words', 'readwrite');
    const store = transaction.objectStore('words');
    const request = store.get(id);
    request.onsuccess = () => {
      if (request.result) store.put({ ...request.result, ...changes });
    };
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function removeWord(id) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('words', 'readwrite');
    transaction.objectStore('words').delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function showError(error) {
  console.error(error);
  message.textContent = 'Something went wrong saving your words. Please check your browser storage and try again.';
}

async function render() {
  const words = (await readWords()).sort((a, b) => b.createdAt - a.createdAt);
  $('#word-count').textContent = words.length;
  $('#list-empty').hidden = words.length > 0;
  list.replaceChildren();
  for (const word of words) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'word-item' + (word.id === selected ? ' active' : '');
    button.textContent = word.word;
    if (word.id === selected) button.setAttribute('aria-current', 'true');
    button.addEventListener('click', () => selectWord(word.id).catch(showError));
    list.append(button);
  }
  const word = words.find((item) => item.id === selected);
  $('#empty-state').hidden = Boolean(word);
  $('#word-detail').hidden = !word;
  if (!word) return;
  $('#detail-word').textContent = word.word;
  $('#translation').textContent = word.translation || '—';
  $('#lookup-status').textContent = inFlight.has(word.id) ? 'Looking up your word…' : (word.lookupMessage || '');
  const examples = $('#examples');
  examples.replaceChildren();
  for (const text of word.examples?.length ? word.examples : ['No examples available yet.']) {
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    examples.append(paragraph);
  }
  if (document.activeElement !== notes || notes.dataset.word !== word.id) notes.value = word.note || '';
  notes.dataset.word = word.id;
  $('#notes-status').textContent = 'Saved on this device';
}

async function selectWord(id) {
  selected = id;
  await render();
  const word = (await readWords()).find((item) => item.id === id);
  if (word && !word.translation) await lookupWord(word);
}

async function lookupWord(word) {
  if (inFlight.has(word.id)) return;
  inFlight.add(word.id);
  await render();
  try {
    const translationURL = new URL('https://api.mymemory.translated.net/get');
    translationURL.searchParams.set('q', word.word);
    translationURL.searchParams.set('langpair', 'en|he');
    const [translationResult, dictionaryResult] = await Promise.allSettled([
      fetch(translationURL).then(async (response) => {
        if (!response.ok) throw new Error('Translation service unavailable');
        const data = await response.json();
        if (data.responseStatus !== 200 || !data.responseData?.translatedText) throw new Error('Translation not available');
        return data.responseData.translatedText;
      }),
      fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.word)}`).then(async (response) => {
        if (!response.ok) throw new Error('Examples not available');
        const entries = await response.json();
        return [...new Set(entries.flatMap((entry) => (entry.meanings || []).flatMap((meaning) =>
          (meaning.definitions || []).map((definition) => definition.example).filter(Boolean))))].slice(0, 3);
      })
    ]);
    const changes = {};
    if (translationResult.status === 'fulfilled') changes.translation = translationResult.value;
    if (dictionaryResult.status === 'fulfilled') changes.examples = dictionaryResult.value;
    const problems = [];
    if (translationResult.status === 'rejected') problems.push('Translation unavailable. Please try Refresh.');
    if (dictionaryResult.status === 'rejected') problems.push('Examples unavailable for this word.');
    changes.lookupMessage = problems.join(' ');
    await updateWord(word.id, changes);
  } finally {
    inFlight.delete(word.id);
    await render();
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!db) return;
  const word = input.value.trim().replace(/\s+/g, ' ');
  if (!word) return;
  message.textContent = '';
  const id = word.toLocaleLowerCase('en');
  try {
    const existing = (await readWords()).find((item) => item.id === id);
    if (!existing) await writeWord({ id, word, createdAt: Date.now(), translation: '', examples: [], note: '' });
    input.value = '';
    await selectWord(id);
  } catch (error) {
    showError(error);
  }
});

$('#refresh-button').addEventListener('click', async () => {
  try {
    const word = (await readWords()).find((item) => item.id === selected);
    if (word) await lookupWord(word);
  } catch (error) {
    showError(error);
  }
});

$('#delete-button').addEventListener('click', async () => {
  if (!selected || !confirm('Remove this word and its notes from your collection?')) return;
  try {
    await removeWord(selected);
    selected = null;
    await render();
  } catch (error) {
    showError(error);
  }
});

async function saveNote() {
  const id = notes.dataset.word;
  if (!id) return;
  $('#notes-status').textContent = 'Saving…';
  try {
    await updateWord(id, { note: notes.value });
    if (selected === id) $('#notes-status').textContent = 'Saved on this device';
  } catch (error) {
    $('#notes-status').textContent = 'Could not save note';
    showError(error);
  }
}
notes.addEventListener('input', saveNote);
$('#save-note').addEventListener('click', saveNote);

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const micButton = $('#mic-button');
if (SpeechRecognition) {
  const recognition = new SpeechRecognition();
  recognition.lang = 'en-US';
  recognition.interimResults = false;
  recognition.onstart = () => {
    micButton.classList.add('listening');
    micButton.setAttribute('aria-label', 'Listening');
    message.textContent = 'Listening… speak an English word or phrase.';
  };
  recognition.onresult = (event) => {
    input.value = event.results[0][0].transcript.slice(0, input.maxLength);
    message.textContent = 'Captured! Add the word when you are ready.';
    input.focus();
  };
  recognition.onerror = () => { message.textContent = 'Microphone input was unavailable. Check your permissions and try again.'; };
  recognition.onend = () => {
    micButton.classList.remove('listening');
    micButton.setAttribute('aria-label', 'Speak a word');
  };
  micButton.addEventListener('click', () => {
    try { recognition.start(); } catch { message.textContent = 'The microphone is already listening.'; }
  });
} else {
  micButton.disabled = true;
  micButton.title = 'Speech recognition is not supported in this browser';
}

openDatabase().then((database) => {
  db = database;
  return render();
}).catch(showError);
