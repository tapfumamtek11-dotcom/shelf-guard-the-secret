const fs = require('fs');

const TOPIC_KEYWORDS = [
  { id: 'hours', topic: 'Opening Hours', keywords: ['open', 'close', 'hour', 'time', 'saturday', 'sunday', 'monday', 'friday', 'holiday', 'public', 'weekend'] },
  { id: 'borrowing', topic: 'Borrowing Limits', keywords: ['borrow', 'book', 'books', 'form', 'many', 'long', 'days', 'limit', 'keep', 'privilege'] },
  { id: 'renewals', topic: 'Renewals', keywords: ['renew', 'renewal', 'extend', 'extension', 'reserve', 'reserved'] },
  { id: 'overdue', topic: 'Overdue Books', keywords: ['overdue', 'late', 'fine', 'fines', 'penalty', 'pause', 'paused', 'money'] },
  { id: 'lost_books', topic: 'Lost Books', keywords: ['lost', 'lose', 'missing', 'damage', 'replace', 'replacement', 'cost', 'pay'] },
  { id: 'reference', topic: 'Reference Materials', keywords: ['reference', 'encyclopaedia', 'encyclopedia', 'dictionary', 'dictionaries', 'home', 'take out'] },
  { id: 'past_papers', topic: 'Past Exam Papers', keywords: ['zimsec', 'past', 'exam', 'paper', 'papers', 'o-level', 'a-level', '2015', '2025', 'revision', 'revise'] },
  { id: 'computers', topic: 'Computers', keywords: ['computer', 'computers', 'pc', 'slot', 'slots', 'minute', 'minutes', '45', 'desk', 'book'] },
  { id: 'printing', topic: 'Printing', keywords: ['print', 'printing', 'page', 'pages', 'free', 'cent', 'cents', 'cost', 'paper'] },
  { id: 'study_spaces', topic: 'Study Spaces', keywords: ['study', 'quiet', 'upstairs', 'group', 'room', 'space', 'spaces', 'people', 'ahead'] },
  { id: 'holidays', topic: 'School Holidays', keywords: ['holiday', 'holidays', 'vacation', 'break'] },
  { id: 'food_drink', topic: 'Food & Drink', keywords: ['food', 'eat', 'lunch', 'snack', 'drink', 'water', 'bottle'] },
  { id: 'book_club', topic: 'Book Club', keywords: ['club', 'book club', 'thursday', '14:30', 'meet', 'meeting'] },
  { id: 'lost_property', topic: 'Lost Property', keywords: ['property', 'left', 'found', '30 days', 'belongings'] },
  { id: 'staff', topic: 'Library Staff', keywords: ['staff', 'librarian', 'assistant', 'mrs dube', 'dube', 'mr ncube', 'ncube', 'who'] },
];

class KnowledgeBase {
  constructor(factSheetPath) {
    this.factSheetPath = factSheetPath;
    this.rawText = '';
    this.entries = [];
    this.load();
  }

  load() {
    if (!fs.existsSync(this.factSheetPath)) {
      throw new Error(`Fact sheet not found at ${this.factSheetPath}`);
    }
    this.rawText = fs.readFileSync(this.factSheetPath, 'utf8').trim();
    const lines = this.rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith('- '));

    this.entries = lines.map((line, idx) => {
      const clean = line.slice(2).trim();
      const lower = clean.toLowerCase();
      const matchedMeta =
        TOPIC_KEYWORDS.find((t) => t.keywords.some((kw) => lower.includes(kw))) || {
          id: `policy_${idx}`,
          topic: clean.split(':')[0] || `Policy ${idx + 1}`,
          keywords: [],
        };

      return {
        id: matchedMeta.id,
        topic: matchedMeta.topic,
        text: clean,
        keywords: matchedMeta.keywords,
      };
    });
  }

  isAvailable() {
    return this.rawText.length > 0 && this.entries.length > 0;
  }

  getAllEntries() {
    return this.entries.map(({ id, topic, text }) => ({ id, topic, text }));
  }

  /**
   * Finds the most relevant fact-sheet entries for a query to display
   * in the Context Panel ("Intelligence made visible").
   */
  matchPolicies(query, limit = 4) {
    const qLower = String(query || '').toLowerCase();
    const tokens = qLower.replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter((t) => t.length >= 2);
    if (tokens.length === 0) return [];

    const scored = this.entries.map((entry) => {
      let score = 0;
      const entryLower = entry.text.toLowerCase();
      for (const kw of entry.keywords) {
        if (qLower.includes(kw)) score += 3;
      }
      for (const tok of tokens) {
        if (entryLower.includes(tok)) score += 1;
      }
      return { entry, score };
    });

    return scored
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ entry }) => ({ id: entry.id, topic: entry.topic, text: entry.text }));
  }
}

module.exports = { KnowledgeBase };
