# Wordwell

A personal English-to-Hebrew word notebook. Add words or phrases, select them to look up a translation and example sentences, and keep your own notes alongside the results. Words, translations, examples, and notes are stored in your browser's IndexedDB on this device.

## Run locally

With Node.js installed, run:

```sh
npm start
```

Open [http://localhost:3000](http://localhost:3000). Set `PORT` to use a different port.

Lookups require an internet connection and send the entered word to [MyMemory](https://mymemory.translated.net/) for translation and [Free Dictionary API](https://dictionaryapi.dev/) for examples. Some words and phrases may not have examples. Previously saved results remain available offline; use **Refresh** to retry a lookup.

The microphone uses the browser's speech recognition feature, which is not supported by every browser and requires microphone permission. In supported browsers, speak a word, check the transcription, and then add it. Browser storage is local to the browser and can be lost if its site data is cleared.