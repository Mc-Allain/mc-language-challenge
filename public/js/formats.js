/*
 * Challenge formats: shared by the browser (admin editor + player) and the Node server
 * (validation on save).
 *
 * Admins write each challenge in a simple text format. parse(type, source) turns that text
 * into the JSON "content" the player uses, or throws an Error with a helpful message.
 *
 * To add a new format: add an entry to TYPES here and a renderer with the same key in player.js.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Formats = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- helpers ---------- */

  function fail(message) {
    throw new Error(message);
  }

  // Non-empty trimmed lines, each with its 1-based line number.
  function lines(source) {
    return String(source || '')
      .split(/\r?\n/)
      .map((text, i) => ({ text: text.trim(), n: i + 1 }))
      .filter((l) => l.text);
  }

  function splitOnce(text, sep) {
    const i = text.indexOf(sep);
    if (i < 0) return null;
    return [text.slice(0, i).trim(), text.slice(i + sep.length).trim()];
  }

  function alternatives(text) {
    return text.split('|').map((s) => s.trim()).filter(Boolean);
  }

  // "Yo [soy|estoy] aquí" -> [{t:'text',v:'Yo '}, {t:'blank',answers:['soy','estoy']}, {t:'text',v:' aquí'}]
  function parseBlanks(text, where) {
    const parts = [];
    const re = /\[([^\]]*)\]/g;
    let last = 0;
    let m;
    while ((m = re.exec(text))) {
      if (m.index > last) parts.push({ t: 'text', v: text.slice(last, m.index) });
      const answers = alternatives(m[1]);
      if (!answers.length) fail(`${where}: the brackets [ ] are empty.`);
      parts.push({ t: 'blank', answers });
      last = re.lastIndex;
    }
    if (last < text.length) parts.push({ t: 'text', v: text.slice(last) });
    return parts;
  }

  const blankCount = (parts) => parts.filter((p) => p.t === 'blank').length;

  // "front = back" lines.
  function pairs(source, { min = 1, what = 'line' } = {}) {
    const items = lines(source).map(({ text, n }) => {
      const pair = splitOnce(text, '=');
      if (!pair || !pair[0] || !pair[1]) fail(`Line ${n}: write it as "word = meaning".`);
      return { front: pair[0], back: pair[1] };
    });
    if (items.length < min) fail(`Add at least ${min} ${what}${min > 1 ? 's' : ''}.`);
    return items;
  }

  // Quiz questions, separated by empty lines:
  //   Question text
  //   * correct option
  //   - wrong option
  //   > optional explanation
  function questions(source, lineOffset) {
    const blocks = [];
    let current = null;
    String(source || '')
      .split(/\r?\n/)
      .forEach((raw, i) => {
        const text = raw.trim();
        if (!text) {
          current = null;
          return;
        }
        if (!current) {
          current = { start: i + 1 + (lineOffset || 0), lines: [] };
          blocks.push(current);
        }
        current.lines.push(text);
      });
    if (!blocks.length) fail('Add at least one question.');

    return blocks.map((b, qi) => {
      const where = `Question ${qi + 1} (line ${b.start})`;
      const q = { question: '', options: [], explanation: '' };
      const qText = [];
      for (const l of b.lines) {
        if (l.startsWith('*')) q.options.push({ text: l.slice(1).trim(), correct: true });
        else if (l.startsWith('-')) q.options.push({ text: l.slice(1).trim(), correct: false });
        else if (l.startsWith('>')) q.explanation = (q.explanation + ' ' + l.slice(1).trim()).trim();
        else if (q.options.length) fail(`${where}: start each option with * (correct) or - (wrong).`);
        else qText.push(l);
      }
      q.question = qText.join(' ');
      if (!q.question) fail(`${where}: the question text is missing.`);
      if (q.options.some((o) => !o.text)) fail(`${where}: an option is empty.`);
      if (q.options.length < 2) fail(`${where}: add at least 2 options.`);
      if (!q.options.some((o) => o.correct)) fail(`${where}: mark the correct option with *.`);
      return q;
    });
  }

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  /* ---------- the formats ---------- */

  const TYPES = {
    flashcards: {
      label: 'Flashcards',
      icon: '🃏',
      description: 'Flip each card and say whether you knew it.',
      help: 'One card per line: front = back.',
      example: 'el perro = the dog\nel gato = the cat\nla casa = the house\nel libro = the book',
      sampleTitle: 'Everyday words',
      parse: (src) => ({ items: pairs(src, { what: 'card' }) }),
      describe: (c) => plural(c.items.length, 'card'),
    },

    vocabulary: {
      label: 'Vocabulary quiz',
      icon: '🔤',
      description: 'Pick the right meaning for each word.',
      help: 'One word per line: word = meaning. Wrong choices are taken from the other words, so add at least 4.',
      example: 'rojo = red\nazul = blue\nverde = green\namarillo = yellow\nnegro = black',
      sampleTitle: 'Colours',
      parse: (src) => ({ items: pairs(src, { min: 2, what: 'word' }) }),
      describe: (c) => plural(c.items.length, 'word'),
    },

    fill_blank: {
      label: 'Fill in the blank',
      icon: '✏️',
      description: 'Type the missing words.',
      help: 'One sentence per line. Put each missing word in [brackets]. Separate other accepted answers with | like [soy|estoy].',
      example: 'Yo [soy] estudiante.\nNosotros [vivimos] en Madrid.\nElla [tiene] dos hermanos.\n¿Cómo te [llamas]?',
      sampleTitle: 'Common verbs',
      parse(src) {
        const items = lines(src).map(({ text, n }) => {
          const parts = parseBlanks(text, `Line ${n}`);
          if (!blankCount(parts)) fail(`Line ${n} has no [blank]. Put the missing word in [brackets].`);
          return { parts };
        });
        if (!items.length) fail('Add at least one sentence.');
        return { items };
      },
      describe: (c) =>
        `${plural(c.items.reduce((s, i) => s + blankCount(i.parts), 0), 'blank')} in ${plural(c.items.length, 'sentence')}`,
    },

    multiple_choice: {
      label: 'Quiz (multiple choice)',
      icon: '❓',
      description: 'Choose the correct answer for each question.',
      help: 'Separate questions with an empty line. First line: the question. Then options: * for correct, - for wrong. Optional: > explanation. Mark several * to make a "select all that apply" question.',
      example:
        '¿Cómo se dice "good morning"?\n* Buenos días\n- Buenas noches\n- Hasta luego\n> "Buenas noches" means good night.\n\nWhich are days of the week?\n* lunes\n* viernes\n- enero\n- verano',
      sampleTitle: 'Greetings quiz',
      parse: (src) => ({ questions: questions(src) }),
      describe: (c) => plural(c.questions.length, 'question'),
    },

    conversation: {
      label: 'Complete the conversation',
      icon: '💬',
      description: 'Fill in the missing words of the dialogue.',
      help: 'One line per turn: Speaker: what they say. Put missing words in [brackets], with | for other accepted answers.',
      example:
        'Ana: ¡Hola! ¿Cómo [estás]?\nLuis: Muy [bien], gracias. ¿Y tú?\nAna: Bien. ¿De dónde [eres]?\nLuis: Soy [de] México.',
      sampleTitle: 'Meeting someone',
      parse(src) {
        let blanks = 0;
        const items = lines(src).map(({ text, n }) => {
          const m = text.match(/^([^:：]{1,40})[:：]\s*(.+)$/);
          if (!m) fail(`Line ${n}: start with the speaker's name, like "Ana: Hola".`);
          const parts = parseBlanks(m[2], `Line ${n}`);
          blanks += blankCount(parts);
          return { speaker: m[1].trim(), parts };
        });
        if (!items.length) fail('Add at least one line of dialogue.');
        if (!blanks) fail('Put at least one missing word in [brackets].');
        return { items };
      },
      describe: (c) =>
        `${plural(c.items.length, 'line')}, ${plural(c.items.reduce((s, i) => s + blankCount(i.parts), 0), 'blank')}`,
    },

    reading: {
      label: 'Reading comprehension',
      icon: '📖',
      description: 'Read the text, then answer the questions.',
      help: 'Write the text first (empty line = new paragraph). Then a line with only --- and the questions in quiz format (* correct, - wrong, > explanation).',
      example:
        'Me llamo Sofía y tengo veinte años. Vivo en Sevilla con mi familia.\n\nTodos los días voy a la universidad en bicicleta. Por la tarde, trabajo en una cafetería.\n\n---\n¿Dónde vive Sofía?\n* En Sevilla\n- En Madrid\n- En Barcelona\n\n¿Cómo va a la universidad?\n- En autobús\n* En bicicleta\n- A pie',
      sampleTitle: 'Sofía\'s day',
      parse(src) {
        const all = String(src || '').split(/\r?\n/);
        const sep = all.findIndex((l) => l.trim() === '---');
        if (sep < 0) fail('Add a line with only --- between the text and the questions.');
        const passage = all
          .slice(0, sep)
          .join('\n')
          .split(/\n\s*\n/)
          .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
          .filter(Boolean);
        if (!passage.length) fail('The reading text (before ---) is empty.');
        return { passage, questions: questions(all.slice(sep + 1).join('\n'), sep + 1) };
      },
      describe: (c) => `${plural(c.passage.length, 'paragraph')}, ${plural(c.questions.length, 'question')}`,
    },

    typing: {
      label: 'Read & type',
      icon: '⌨️',
      description: 'Read each sentence and type it out exactly.',
      help: 'One sentence per line. Optional: add = and a translation to show as a hint.',
      example: 'Buenos días, señora. = Good morning, madam.\nMe gusta mucho el café. = I like coffee a lot.\n¿Dónde está la estación? = Where is the station?',
      sampleTitle: 'Type it out',
      parse(src) {
        const items = lines(src).map(({ text }) => {
          const pair = splitOnce(text, '=');
          return pair && pair[0] ? { text: pair[0], hint: pair[1] } : { text, hint: '' };
        });
        if (!items.length) fail('Add at least one sentence.');
        return { items };
      },
      describe: (c) => plural(c.items.length, 'sentence'),
    },

    dictation: {
      label: 'Listen & type',
      icon: '🎧',
      description: 'Listen to each sentence and type what you hear.',
      help: 'One sentence per line. The browser reads it aloud using the language code (e.g. "es"). Optional: = translation, shown after answering.',
      example: 'Hola, ¿qué tal? = Hi, how are you?\nTengo hambre. = I am hungry.\nHace mucho calor hoy. = It is very hot today.',
      sampleTitle: 'Listening practice',
      parse(src) {
        const items = lines(src).map(({ text }) => {
          const pair = splitOnce(text, '=');
          return pair && pair[0] ? { text: pair[0], hint: pair[1] } : { text, hint: '' };
        });
        if (!items.length) fail('Add at least one sentence.');
        return { items };
      },
      describe: (c) => plural(c.items.length, 'sentence'),
    },

    translation: {
      label: 'Translate into English',
      icon: '🌐',
      description: 'Write the English translation of each sentence.',
      help: 'One per line: sentence => English translation. Separate other accepted translations with |.',
      example:
        "Tengo un perro. => I have a dog. | I've got a dog.\n¿Dónde está el baño? => Where is the bathroom? | Where is the toilet?\nHoy hace frío. => It is cold today. | It's cold today. | Today it is cold.",
      sampleTitle: 'Simple sentences',
      parse(src) {
        const items = lines(src).map(({ text, n }) => {
          const pair = splitOnce(text, '=>');
          if (!pair || !pair[0] || !pair[1]) fail(`Line ${n}: write it as "sentence => English translation".`);
          const answers = alternatives(pair[1]);
          if (!answers.length) fail(`Line ${n}: the translation is missing.`);
          return { source: pair[0], answers };
        });
        if (!items.length) fail('Add at least one sentence.');
        return { items };
      },
      describe: (c) => plural(c.items.length, 'sentence'),
    },

    matching: {
      label: 'Match the pairs',
      icon: '🔗',
      description: 'Match each word with its meaning.',
      help: 'One pair per line: left = right. Add at least 2 pairs.',
      example: 'uno = one\ndos = two\ntres = three\ncuatro = four\ncinco = five',
      sampleTitle: 'Numbers 1–5',
      parse: (src) => ({ items: pairs(src, { min: 2, what: 'pair' }) }),
      describe: (c) => plural(c.items.length, 'pair'),
    },

    word_order: {
      label: 'Put the words in order',
      icon: '🧩',
      description: 'Click the words in the right order to build the sentence.',
      help: 'One sentence per line; the words get shuffled. For languages without spaces, split the pieces with / (like 私/は/学生/です). Optional: = translation as a hint.',
      example: 'Yo quiero un café. = I want a coffee.\nMi hermana vive en Lima. = My sister lives in Lima.\n¿Dónde está tu casa? = Where is your house?',
      sampleTitle: 'Build the sentence',
      parse(src) {
        const items = lines(src).map(({ text, n }) => {
          const pair = splitOnce(text, '=');
          const sentence = pair && pair[0] ? pair[0] : text;
          const hint = pair && pair[0] ? pair[1] : '';
          const slashed = sentence.includes('/');
          const words = (slashed ? sentence.split('/') : sentence.split(/\s+/)).map((w) => w.trim()).filter(Boolean);
          if (words.length < 2) fail(`Line ${n}: a sentence needs at least 2 words.`);
          return { words, joiner: slashed ? '' : ' ', hint };
        });
        if (!items.length) fail('Add at least one sentence.');
        return { items };
      },
      describe: (c) => plural(c.items.length, 'sentence'),
    },
  };

  function parse(type, source) {
    const t = TYPES[type];
    if (!t) fail('Unknown challenge type.');
    return t.parse(source);
  }

  function describe(type, content) {
    try {
      return TYPES[type].describe(content);
    } catch {
      return '';
    }
  }

  /* ---------- answer checking ---------- */

  // Case, punctuation and spacing don't matter. Accents are checked separately.
  function normalize(s, ignoreAccents) {
    let t = String(s == null ? '' : s).normalize('NFC').toLowerCase();
    t = t.replace(/[’‘`´]/g, "'");
    t = t.replace(/[.,!?¡¿;:"«»“”„()[\]{}…。、！？「」]/g, ' ');
    if (ignoreAccents) t = t.normalize('NFD').replace(/[̀-ͯ]/g, '');
    return t.replace(/\s+/g, ' ').trim();
  }

  // -> { status: 'correct' | 'accent' | 'wrong', expected }
  function check(input, answers) {
    const list = Array.isArray(answers) ? answers : [answers];
    const given = normalize(input);
    if (given) {
      const exact = list.find((a) => normalize(a) === given);
      if (exact) return { status: 'correct', expected: exact };
      const loose = normalize(input, true);
      const close = list.find((a) => normalize(a, true) === loose);
      if (close) return { status: 'accent', expected: close };
    }
    return { status: 'wrong', expected: list[0] };
  }

  return { TYPES, parse, describe, check, normalize };
});
