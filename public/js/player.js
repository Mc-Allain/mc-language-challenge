/*
 * Plays a challenge. One renderer per format in formats.js.
 * Player.mount(root, challenge, { onFinish(score, max), resultActions(score, max) => [nodes] })
 * When something was answered wrong, the result screen offers "Retry mistakes" (a practice
 * round with only those items, not saved) and "Start over" (the whole challenge again).
 */
const Player = (() => {
  'use strict';
  const { el } = App;
  const F = Formats;

  /* ---------- helpers ---------- */

  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // Shuffle, trying not to return the original order.
  function scramble(list, same) {
    let a = shuffle(list);
    for (let i = 0; i < 10 && list.length > 1 && same(a, list); i++) a = shuffle(list);
    return a;
  }

  const feedback = (kind, ...text) => el('div', { class: `feedback ${kind}` }, ...text);

  function nextButton(step, label = 'Next →') {
    return el('button', { type: 'button', class: 'btn primary', onclick: step.next }, label);
  }

  // Shows items one at a time with a progress bar.
  // Items not marked correct are collected, so the learner can retry just those.
  // makeRetry(wrongItems) builds the content for that retry (default: same content, fewer items).
  function stepper(box, items, renderItem, ctx, makeRetry) {
    const total = items.length;
    let index = 0;
    let score = 0;
    let gotIt = false;
    const wrong = [];
    const counter = el('span', { class: 'step-count' });
    const fill = el('span');
    const stage = el('div', { class: 'stage' });
    box.append(el('div', { class: 'step-head' }, counter, el('div', { class: 'bar' }, fill)), stage);

    function show() {
      if (index >= total) {
        const retry = wrong.length
          ? { content: makeRetry ? makeRetry(wrong) : { ...ctx.content, items: wrong }, count: wrong.length }
          : null;
        return ctx.finish(score, total, retry);
      }
      counter.textContent = `${index + 1} / ${total}`;
      fill.style.width = `${(index / total) * 100}%`;
      stage.replaceChildren();
      gotIt = false;
      renderItem(stage, items[index], {
        correct() {
          if (gotIt) return;
          gotIt = true;
          score++;
        },
        next() {
          if (!gotIt) wrong.push(items[index]);
          index++;
          show();
        },
      });
    }
    show();
  }

  // A prompt + one text answer, checked against accepted answers.
  function answerItem(stage, { prompt, answers, placeholder, multiline, noPaste, after }, step) {
    let done = false;
    const input = el(multiline ? 'textarea' : 'input', {
      class: 'answer-input',
      placeholder: placeholder || 'Your answer…',
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: 'false',
      rows: multiline ? 2 : null,
    });
    if (noPaste) input.addEventListener('paste', (e) => e.preventDefault());
    const checkBtn = el('button', { type: 'submit', class: 'btn primary' }, 'Check');
    const actions = el('div', { class: 'actions' }, checkBtn);
    const form = el('form', { class: 'answer-form' }, input, actions);

    if (multiline) {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          form.requestSubmit();
        }
      });
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (done) return;
      done = true;
      const r = F.check(input.value, answers);
      input.readOnly = true;
      input.classList.add(r.status === 'wrong' ? 'is-wrong' : r.status === 'accent' ? 'is-warn' : 'is-right');
      if (r.status !== 'wrong') step.correct();
      const msg =
        r.status === 'correct'
          ? feedback('ok', '✓ Correct!')
          : r.status === 'accent'
            ? feedback('warn', '≈ Almost — watch the accents: ', el('strong', {}, r.expected))
            : feedback('bad', '✗ Correct answer: ', el('strong', {}, r.expected));
      const next = nextButton(step);
      actions.replaceChildren(next);
      form.insertBefore(msg, actions);
      if (after) form.insertBefore(after(), actions);
      next.focus();
    });

    stage.append(prompt, form);
    input.focus();
  }

  // Inline [blank] inputs for fill-in-the-blank and conversations.
  // `line` and `part` remember where each blank came from, for retrying mistakes.
  function renderParts(parts, blanks, line) {
    return parts.map((p, part) => {
      if (p.t === 'text') return document.createTextNode(p.v);
      const size = Math.max(4, ...p.answers.map((a) => a.length)) + 1;
      const input = el('input', { class: 'blank', size, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Missing word' });
      blanks.push({ input, answers: p.answers, line, part, ok: false });
      return input;
    });
  }

  function gradeBlanks(blanks) {
    let score = 0;
    for (const b of blanks) {
      const r = F.check(b.input.value, b.answers);
      b.input.readOnly = true;
      b.ok = r.status !== 'wrong';
      if (!b.ok) {
        b.input.classList.add('is-wrong');
        b.input.after(el('span', { class: 'correction' }, r.expected));
      } else {
        score++;
        b.input.classList.add(r.status === 'accent' ? 'is-warn' : 'is-right');
        if (r.status === 'accent') b.input.after(el('span', { class: 'correction warn' }, r.expected));
      }
    }
    return score;
  }

  // After grading blanks: the lines again, with the blanks answered correctly filled in as
  // plain text, so only the missed ones are asked. keepAll keeps every line (a dialogue needs
  // its context); otherwise only lines with a mistake are kept.
  function blanksRetry(items, blanks, keepAll) {
    const missed = blanks.filter((b) => !b.ok);
    if (!missed.length) return null;
    const filled = new Set(blanks.filter((b) => b.ok).map((b) => `${b.line}:${b.part}`));
    const linesWithMistakes = new Set(missed.map((b) => b.line));
    const retryItems = items
      .map((it, line) => ({
        ...it,
        parts: it.parts.map((p, part) => (p.t === 'blank' && filled.has(`${line}:${part}`) ? { t: 'text', v: p.answers[0] } : p)),
      }))
      .filter((it, line) => keepAll || linesWithMistakes.has(line));
    return { items: retryItems, count: missed.length };
  }

  // "Check answers" button for challenges answered all at once.
  // grade() returns { score, max, retry } (retry: content with only the mistakes, or null).
  function checkFooter(container, grade, ctx) {
    const btn = el('button', { type: 'button', class: 'btn primary' }, 'Check answers');
    const foot = el('div', { class: 'actions check-footer' }, btn);
    btn.addEventListener('click', () => {
      const { score, max, retry } = grade();
      const finish = el('button', { type: 'button', class: 'btn primary', onclick: () => ctx.finish(score, max, retry || null) }, 'See results →');
      foot.replaceChildren(feedback(score === max ? 'ok' : 'info', `You got ${score} of ${max} right.`), finish);
      finish.focus();
    });
    container.append(foot);
    return btn;
  }

  // Enter moves to the next blank; on the last one it checks.
  function enterToNext(blanks, checkBtn) {
    blanks.forEach((b, i) => {
      b.input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (blanks[i + 1]) blanks[i + 1].input.focus();
        else if (checkBtn.isConnected) checkBtn.click();
      });
    });
  }

  function renderQuestions(container, questions) {
    return questions.map((q, qi) => {
      const multi = q.options.filter((o) => o.correct).length > 1;
      const name = `q${qi}_${Math.random().toString(36).slice(2, 8)}`;
      const opts = q.options.map((o) => {
        const input = el('input', { type: multi ? 'checkbox' : 'radio', name });
        const label = el('label', { class: 'option' }, input, el('span', {}, o.text));
        return { o, input, label };
      });
      const block = el('div', { class: 'question' },
        el('div', { class: 'q-text' }, `${qi + 1}. ${q.question}`),
        multi && el('div', { class: 'muted small' }, 'Select all that apply.'),
        el('div', { class: 'options' }, opts.map((x) => x.label))
      );
      container.append(block);
      return {
        q,
        grade() {
          let ok = true;
          for (const { o, input, label } of opts) {
            input.disabled = true;
            if (o.correct) label.classList.add('is-right');
            if (input.checked && !o.correct) label.classList.add('is-wrong');
            if (input.checked !== o.correct) ok = false;
          }
          block.classList.add(ok ? 'q-ok' : 'q-bad');
          if (q.explanation) block.append(el('div', { class: 'explanation' }, '💡 ', q.explanation));
          return ok;
        },
      };
    });
  }

  // Grades every question; retry holds the content with only the questions answered wrong.
  function gradeQuestions(qs, content) {
    const results = qs.map((q) => q.grade());
    const wrong = qs.filter((q, i) => !results[i]).map((q) => q.q);
    return {
      score: results.filter(Boolean).length,
      max: qs.length,
      retry: wrong.length ? { content: { ...content, questions: wrong }, count: wrong.length } : null,
    };
  }

  /* ---------- speech (for Listen & type) ---------- */

  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

  function pickVoice(code) {
    if (!canSpeak || !code) return null;
    const voices = speechSynthesis.getVoices();
    const want = code.toLowerCase();
    const base = want.split('-')[0];
    return (
      voices.find((v) => v.lang.toLowerCase() === want) ||
      voices.find((v) => v.lang.toLowerCase().replace('_', '-').split('-')[0] === base) ||
      null
    );
  }

  // Speak one text, or a list of texts one after another (long texts are split into
  // sentences because some browsers stop reading a single long text partway).
  function speak(text, code, rate) {
    speechSynthesis.cancel();
    const v = pickVoice(code);
    for (const part of Array.isArray(text) ? text : [text]) {
      const u = new SpeechSynthesisUtterance(part);
      if (code) u.lang = code;
      if (v) u.voice = v;
      u.rate = rate;
      speechSynthesis.speak(u);
    }
  }

  function toSentences(paragraphs) {
    return paragraphs.flatMap((p) => p.split(/(?<=[.!?。！？])\s+/)).filter(Boolean);
  }

  // A small note that appears if the browser has no voice for this language.
  function voiceNote(code) {
    const note = el('p', { class: 'muted small voice-note' });
    if (!canSpeak || !code) return note;
    const update = () => {
      // Voices load asynchronously in some browsers; until then, say nothing.
      const voices = speechSynthesis.getVoices();
      note.textContent =
        voices.length && !pickVoice(code)
          ? `This browser has no voice for "${code}", so it may sound wrong. Microsoft Edge has more voices, or add the language in your computer's speech settings.`
          : '';
    };
    speechSynthesis.addEventListener('voiceschanged', update);
    update();
    return note;
  }

  /* ---------- speech recognition (for Read aloud) ---------- */

  const getRecognition = () =>
    typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition || null : null;

  const SPEAK_PASS = 0.8; // share of words that must match

  const RECOGNITION_ERRORS = {
    'not-allowed': 'Microphone access is blocked. Allow the microphone (icon in the address bar) and reload, or check yourself below.',
    'service-not-allowed': 'Speech checking is not allowed in this browser. Check yourself below.',
    'audio-capture': 'No microphone was found. Check yourself below.',
    network: 'Speech checking needs an internet connection. Check yourself below.',
    'language-not-supported': "This browser can't recognise this language. Check yourself below.",
  };

  /* ---------- renderers (one per format) ---------- */

  const RENDERERS = {
    study(box, ctx) {
      const blocks = ctx.content.blocks.map((b) => {
        if (b.t === 'heading') return el('h3', { class: 'study-heading' }, b.text);
        if (b.t === 'note') return el('p', { class: 'study-note' }, b.text);
        return el('table', { class: 'table study-table' },
          el('tbody', {},
            b.rows.map((r) => el('tr', {}, el('td', { class: 'study-front' }, r.front), el('td', {}, r.back)))
          )
        );
      });
      const done = el('button', { type: 'button', class: 'btn primary', onclick: () => ctx.finish(1, 1) }, "✓ I've studied this");
      box.append(el('div', { class: 'card study' }, blocks), el('div', { class: 'actions' }, done));
    },

    flashcards(box, ctx) {
      // Random order every time, never the order the admin wrote them in.
      const cards = scramble(ctx.content.items, (a, b) => a.every((x, i) => x === b[i]));
      stepper(box, cards, (stage, item, step) => {
        const card = el('div', { class: 'flashcard', tabindex: '0', role: 'button', 'aria-label': 'Flip card' },
          el('div', { class: 'flashcard-inner' },
            el('div', { class: 'face front' }, item.front),
            el('div', { class: 'face back' }, item.back)
          )
        );
        const knew = el('button', { class: 'btn success', onclick: () => { step.correct(); step.next(); } }, '✓ I knew it');
        const learning = el('button', { class: 'btn', onclick: step.next }, 'Still learning');
        const actions = el('div', { class: 'actions center hidden' }, learning, knew);
        const flip = () => {
          card.classList.toggle('flipped');
          actions.classList.remove('hidden');
        };
        card.addEventListener('click', flip);
        card.addEventListener('keydown', (e) => {
          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            flip();
          }
        });
        stage.append(card, el('p', { class: 'muted center small' }, 'Click the card (or press Space) to flip it.'), actions);
        card.focus();
      }, ctx);
    },

    vocabulary(box, ctx) {
      const all = ctx.content.items;
      // When retrying mistakes, wrong choices still come from the whole word list (pool).
      const pool = ctx.content.pool || all;
      const meanings = [...new Set(pool.map((i) => i.back))];
      const retryWith = (wrong) => ({ ...ctx.content, items: wrong, pool });
      // Random order every time, never the order the admin wrote the words in.
      const order = scramble(all, (a, b) => a.every((x, i) => x === b[i]));
      stepper(box, order, (stage, item, step) => {
        // The admin's own wrong choices come first (shuffled); any gaps are filled from the other words.
        const custom = shuffle(item.wrong || []);
        const others = shuffle(meanings.filter((m) => m !== item.back && !custom.includes(m)));
        const options = shuffle([item.back, ...[...custom, ...others].slice(0, 3)]);
        const grid = el('div', { class: 'choices' });
        let answered = false;
        for (const text of options) {
          const b = el('button', { type: 'button', class: 'choice' }, text);
          b.addEventListener('click', () => {
            if (answered) return;
            answered = true;
            const ok = text === item.back;
            if (ok) step.correct();
            for (const c of grid.children) {
              c.disabled = true;
              if (c.textContent === item.back) c.classList.add('is-right');
            }
            if (!ok) b.classList.add('is-wrong');
            const next = nextButton(step);
            // Native append() would print an empty value as the text "undefined", so drop it first.
            stage.append(...[
              feedback(ok ? 'ok' : 'bad', ok ? '✓ Correct!' : '✗ The answer is: ', !ok && el('strong', {}, item.back)),
              item.explanation && el('div', { class: 'explanation answer-explanation' }, '💡 ', item.explanation),
              el('div', { class: 'actions' }, next),
            ].filter(Boolean));
            next.focus();
          });
          grid.append(b);
        }
        stage.append(el('p', { class: 'muted' }, 'Pick the matching answer:'), el('div', { class: 'prompt-big' }, item.front), grid);
      }, ctx, retryWith);
    },

    fill_blank(box, ctx) {
      const blanks = [];
      const items = ctx.content.items;
      const list = el('ol', { class: 'sentences' }, items.map((it, line) => el('li', {}, renderParts(it.parts, blanks, line))));
      box.append(list);
      const btn = checkFooter(box, () => {
        const score = gradeBlanks(blanks);
        const r = blanksRetry(items, blanks, false); // retry only the sentences with a mistake
        return { score, max: blanks.length, retry: r && { content: { ...ctx.content, items: r.items }, count: r.count } };
      }, ctx);
      enterToNext(blanks, btn);
      if (blanks[0]) blanks[0].input.focus();
    },

    conversation(box, ctx) {
      const blanks = [];
      const items = ctx.content.items;
      const speakers = [...new Set(items.map((i) => i.speaker))];
      const chat = el('div', { class: 'chat' },
        items.map((it, line) =>
          el('div', { class: `bubble-row ${speakers.indexOf(it.speaker) % 2 === 0 ? 'left' : 'right'}` },
            el('div', { class: 'bubble' }, el('div', { class: 'speaker' }, it.speaker), el('div', {}, renderParts(it.parts, blanks, line)))
          )
        )
      );
      box.append(chat);
      const btn = checkFooter(box, () => {
        const score = gradeBlanks(blanks);
        const r = blanksRetry(items, blanks, true); // keep the whole dialogue for context
        return { score, max: blanks.length, retry: r && { content: { ...ctx.content, items: r.items }, count: r.count } };
      }, ctx);
      enterToNext(blanks, btn);
      if (blanks[0]) blanks[0].input.focus();
    },

    multiple_choice(box, ctx) {
      const qs = renderQuestions(box, ctx.content.questions);
      checkFooter(box, () => gradeQuestions(qs, ctx.content), ctx);
    },

    reading(box, ctx) {
      const passage = el('article', { class: 'passage' }, ctx.content.passage.map((p) => el('p', {}, p)));
      const qWrap = el('div', { class: 'reading-questions' });
      box.append(el('div', { class: 'reading-layout' }, passage, qWrap));
      const qs = renderQuestions(qWrap, ctx.content.questions);
      checkFooter(qWrap, () => gradeQuestions(qs, ctx.content), ctx);
    },

    listening(box, ctx) {
      const code = ctx.language.code;
      const sentences = toSentences(ctx.content.passage);
      const transcript = el('article', { class: 'passage hidden' },
        el('div', { class: 'preview-label' }, 'Transcript'),
        ctx.content.passage.map((p) => el('p', {}, p))
      );
      const audio = canSpeak
        ? el('div', { class: 'listen-card' },
            el('div', { class: 'listen-icon' }, '🎧'),
            el('p', { class: 'muted' }, 'Listen to the recording, as many times as you like. You will see the text after you check your answers.'),
            el('div', { class: 'actions center' },
              el('button', { type: 'button', class: 'btn primary', onclick: () => speak(sentences, code, 0.95) }, '🔊 Play'),
              el('button', { type: 'button', class: 'btn', onclick: () => speak(sentences, code, 0.7) }, '🐢 Slower'),
              el('button', { type: 'button', class: 'btn ghost', onclick: () => speechSynthesis.cancel() }, '⏹ Stop')
            ),
            voiceNote(code)
          )
        : feedback('warn', "Your browser can't read aloud, so here is the text to read instead:");
      if (!canSpeak) transcript.classList.remove('hidden');

      const qWrap = el('div', { class: 'reading-questions' });
      box.append(el('div', { class: 'reading-layout' }, el('div', { class: 'listen-side' }, audio, transcript), qWrap));
      const qs = renderQuestions(qWrap, ctx.content.questions);
      checkFooter(qWrap, () => {
        transcript.classList.remove('hidden');
        return gradeQuestions(qs, ctx.content);
      }, ctx);
    },

    speaking(box, ctx) {
      const code = ctx.language.code;
      const Recognition = getRecognition();

      stepper(box, ctx.content.items, (stage, item, step) => {
        let best = 0; // best share of matching words over all tries
        let done = false;
        let rec = null;
        let listening = false;

        const status = el('p', { class: 'muted small speak-status' });
        const result = el('div', { class: 'spoken-result' });
        const actions = el('div', { class: 'actions' });
        const listenBtn = canSpeak && el('button', { type: 'button', class: 'btn', onclick: () => speak(item.text, code, 0.9) }, '🔊 Listen');
        const micBtn = el('button', { type: 'button', class: 'btn primary mic' }, '🎤 Start speaking');
        const nextBtn = el('button', { type: 'button', class: 'btn' }, 'Skip');

        function moveOn(correct) {
          if (done) return;
          done = true;
          if (rec) rec.abort();
          if (canSpeak) speechSynthesis.cancel();
          if (correct) step.correct();
          step.next();
        }
        nextBtn.addEventListener('click', () => moveOn(best >= SPEAK_PASS));

        // Browsers without speech recognition (or with the microphone blocked): learner checks themselves.
        function selfCheck(message) {
          status.textContent = message;
          actions.replaceChildren(
            ...[listenBtn,
              el('button', { type: 'button', class: 'btn success', onclick: () => moveOn(true) }, '✓ I said it right'),
              el('button', { type: 'button', class: 'btn', onclick: () => moveOn(false) }, 'Not yet')].filter(Boolean)
          );
        }

        function showResult(heard) {
          const r = Formats.compareSpoken(item.text, heard);
          best = Math.max(best, r.ratio);
          const pct = Math.round(r.ratio * 100);
          result.replaceChildren(
            el('div', { class: 'spoken-words' }, r.words.map((w) => el('span', { class: `spoken-word ${w.ok ? 'ok' : 'miss'}` }, w.text))),
            el('p', { class: 'muted small' }, 'We heard: ', el('em', {}, heard)),
            r.ratio >= SPEAK_PASS
              ? feedback('ok', `✓ Great! ${pct}% of the words matched.`)
              : feedback('warn', `${pct}% of the words matched. Red words were not recognised: try again, or move on.`)
          );
          micBtn.textContent = '🎤 Try again';
          nextBtn.textContent = 'Next →';
          nextBtn.className = r.ratio >= SPEAK_PASS ? 'btn primary' : 'btn';
          if (r.ratio >= SPEAK_PASS) nextBtn.focus();
        }

        function start() {
          if (listening) {
            rec.stop();
            return;
          }
          if (canSpeak) speechSynthesis.cancel();
          rec = new Recognition();
          if (code) rec.lang = code;
          rec.interimResults = true;
          rec.maxAlternatives = 5;
          rec.continuous = false;

          const finals = [];
          let errorCode = '';
          rec.onresult = (e) => {
            let interim = '';
            for (let i = e.resultIndex; i < e.results.length; i++) {
              const res = e.results[i];
              if (res.isFinal) finals[i] = Array.from(res, (a) => a.transcript);
              else interim += res[0].transcript;
            }
            if (interim) status.textContent = `Hearing: ${interim}`;
          };
          rec.onerror = (e) => {
            errorCode = e.error;
          };
          rec.onend = () => {
            listening = false;
            micBtn.classList.remove('recording');
            if (done) return;
            const got = finals.filter(Boolean);
            if (got.length) {
              // Several alternatives for one phrase: keep the one closest to the sentence.
              const candidates = got.length === 1 ? got[0] : [got.map((alts) => alts[0]).join(' ')];
              const heard = candidates.reduce((a, b) =>
                Formats.compareSpoken(item.text, b).ratio > Formats.compareSpoken(item.text, a).ratio ? b : a
              );
              status.textContent = '';
              showResult(heard.trim());
            } else if (RECOGNITION_ERRORS[errorCode]) {
              selfCheck(RECOGNITION_ERRORS[errorCode]);
            } else {
              micBtn.textContent = best ? '🎤 Try again' : '🎤 Start speaking';
              status.textContent = errorCode === 'aborted' ? '' : "Didn't catch that. Press the microphone and read the sentence again.";
            }
          };

          try {
            rec.start();
          } catch {
            selfCheck('The microphone could not be started. Check yourself below.');
            return;
          }
          listening = true;
          micBtn.textContent = '⏹ Stop';
          micBtn.classList.add('recording');
          status.textContent = 'Listening… read the sentence out loud now.';
        }
        micBtn.addEventListener('click', start);

        stage.append(...[
          el('p', { class: 'muted' }, 'Read this sentence out loud:'),
          el('div', { class: 'prompt-big' }, item.text),
          item.hint && el('p', { class: 'muted small' }, item.hint),
          actions, status, result, voiceNote(code),
        ].filter(Boolean));
        if (Recognition) actions.append(...[listenBtn, micBtn, nextBtn].filter(Boolean));
        else selfCheck("This browser can't check speech (use Chrome or Edge for that). Read the sentence out loud, then mark yourself:");
      }, ctx);
    },

    typing(box, ctx) {
      stepper(box, ctx.content.items, (stage, item, step) => {
        answerItem(stage, {
          prompt: el('div', {},
            el('p', { class: 'muted' }, 'Type this sentence:'),
            el('div', { class: 'prompt-big' }, item.text),
            item.hint && el('p', { class: 'muted small' }, item.hint)
          ),
          answers: [item.text],
          multiline: true,
          noPaste: true,
          placeholder: 'Type it here…',
        }, step);
      }, ctx);
    },

    dictation(box, ctx) {
      const code = ctx.language.code;
      stepper(box, ctx.content.items, (stage, item, step) => {
        const prompt = canSpeak
          ? el('div', { class: 'listen' },
              el('p', { class: 'muted' }, 'Listen and type what you hear:'),
              el('div', { class: 'actions' },
                el('button', { type: 'button', class: 'btn', onclick: () => speak(item.text, code, 1) }, '🔊 Play'),
                el('button', { type: 'button', class: 'btn', onclick: () => speak(item.text, code, 0.6) }, '🐢 Slower')
              ),
              voiceNote(code)
            )
          : el('div', {},
              feedback('warn', "Your browser can't read aloud, so here is the sentence to type:"),
              el('div', { class: 'prompt-big' }, item.text)
            );
        answerItem(stage, {
          prompt,
          answers: [item.text],
          multiline: true,
          placeholder: 'Type what you hear…',
          after: () => el('p', { class: 'muted' }, 'You heard: ', el('strong', {}, item.text), item.hint ? ` — ${item.hint}` : ''),
        }, step);
        if (canSpeak) setTimeout(() => speak(item.text, code, 1), 250);
      }, ctx);
    },

    translation(box, ctx) {
      stepper(box, ctx.content.items, (stage, item, step) => {
        answerItem(stage, {
          prompt: el('div', {}, el('p', { class: 'muted' }, 'Translate into English:'), el('div', { class: 'prompt-big' }, item.source)),
          answers: item.answers,
          placeholder: 'English translation…',
        }, step);
      }, ctx);
    },

    matching(box, ctx) {
      const pairs = ctx.content.items.map((p, i) => ({ ...p, i }));
      const missed = new Set();
      let selected = null;
      let matched = 0;
      const left = el('div', { class: 'match-col' });
      const right = el('div', { class: 'match-col' });
      const status = el('p', { class: 'muted' }, 'Pick an item on the left, then its match on the right.');

      for (const p of shuffle(pairs)) {
        const b = el('button', { type: 'button', class: 'match-item' }, p.front);
        b.addEventListener('click', () => {
          if (b.classList.contains('is-right')) return;
          for (const c of left.children) c.classList.remove('selected');
          b.classList.add('selected');
          selected = { p, b };
        });
        left.append(b);
      }
      for (const p of shuffle(pairs)) {
        const b = el('button', { type: 'button', class: 'match-item' }, p.back);
        b.addEventListener('click', () => {
          if (!selected || b.classList.contains('is-right')) return;
          if (p.back === selected.p.back) {
            selected.b.classList.remove('selected');
            selected.b.classList.add('is-right');
            b.classList.add('is-right');
            selected = null;
            if (++matched === pairs.length) done();
          } else {
            missed.add(selected.p.i);
            b.classList.add('is-wrong', 'shake');
            setTimeout(() => b.classList.remove('is-wrong', 'shake'), 500);
          }
        });
        right.append(b);
      }

      // Retry the pairs missed on the first try. Matching 1 or 2 pairs is too easy, so
      // other pairs are added to make at least 3 (when the set has that many).
      function retryContent() {
        if (!missed.size) return null;
        const items = ctx.content.items;
        const chosen = items.filter((_, i) => missed.has(i));
        const extra = shuffle(items.filter((_, i) => !missed.has(i))).slice(0, Math.max(0, 3 - chosen.length));
        return { content: { ...ctx.content, items: shuffle([...chosen, ...extra]) }, count: missed.size };
      }

      function done() {
        const score = pairs.length - missed.size;
        const finish = el('button', { type: 'button', class: 'btn primary', onclick: () => ctx.finish(score, pairs.length, retryContent()) }, 'See results →');
        status.replaceWith(feedback('ok', `All matched! ${score} of ${pairs.length} on the first try.`));
        box.append(el('div', { class: 'actions' }, finish));
        finish.focus();
      }

      box.append(status, el('div', { class: 'match-grid' }, left, right));
    },

    word_order(box, ctx) {
      stepper(box, ctx.content.items, (stage, item, step) => {
        const tokens = item.words.map((w, i) => ({ w, i }));
        const pool = scramble(tokens, (a, b) => a.map((t) => t.w).join('\u0001') === b.map((t) => t.w).join('\u0001'));
        const answer = [];
        let done = false;
        const answerEl = el('div', { class: 'word-answer' });
        const poolEl = el('div', { class: 'word-pool' });
        const checkBtn = el('button', { type: 'button', class: 'btn primary' }, 'Check');
        const actions = el('div', { class: 'actions' }, checkBtn);

        function draw() {
          answerEl.replaceChildren(
            ...(answer.length
              ? answer.map((t, k) => el('button', { type: 'button', class: 'chip', disabled: done, onclick: () => { answer.splice(k, 1); pool.push(t); draw(); } }, t.w))
              : [el('span', { class: 'muted small' }, 'Click the words below in the right order.')])
          );
          poolEl.replaceChildren(
            ...pool.map((t, k) => el('button', { type: 'button', class: 'chip', disabled: done, onclick: () => { pool.splice(k, 1); answer.push(t); draw(); } }, t.w))
          );
          checkBtn.disabled = pool.length > 0;
        }

        checkBtn.addEventListener('click', () => {
          done = true;
          const ok = answer.map((t) => t.w).join('\u0001') === item.words.join('\u0001');
          if (ok) step.correct();
          answerEl.classList.add(ok ? 'is-right' : 'is-wrong');
          draw();
          const next = nextButton(step);
          actions.replaceChildren(next);
          stage.insertBefore(
            feedback(ok ? 'ok' : 'bad', ok ? '✓ Correct!' : '✗ Correct order: ', !ok && el('strong', {}, item.words.join(item.joiner))),
            actions
          );
          next.focus();
        });

        stage.append(
          el('p', { class: 'muted' }, item.hint ? `Meaning: ${item.hint}` : 'Put the words in the right order:'),
          answerEl, poolEl, actions
        );
        draw();
      }, ctx);
    },
  };

  /* ---------- results ---------- */

  function resultMessage(pct) {
    if (pct === 100) return ['🏆', 'Perfect!'];
    if (pct >= 80) return ['🎉', 'Great job!'];
    if (pct >= 50) return ['👍', 'Good effort!'];
    return ['💪', 'Keep practising!'];
  }

  function showResult(root, challenge, score, max, opts, retry) {
    const extra = opts.resultActions ? opts.resultActions(score, max) : [];
    if (challenge.type === 'study') {
      root.replaceChildren(
        el('div', { class: 'result card center' },
          el('div', { class: 'result-emoji' }, '📚'),
          el('h2', {}, 'Study complete!'),
          el('p', { class: 'muted' }, 'Now put it into practice in the next challenge.'),
          el('div', { class: 'actions center' },
            el('button', { type: 'button', class: 'btn', onclick: () => mount(root, challenge, opts) }, '↻ Study again'),
            extra
          )
        )
      );
      return;
    }
    const pct = max ? Math.round((score * 100) / max) : 0;
    const practice = !!opts.practice;
    const original = opts.original || challenge;
    const [emoji, text] = practice && score === max ? ['🎉', 'All fixed!'] : resultMessage(pct);

    // Start over: the full challenge again (a normal, saved attempt).
    const startOver = el('button', {
      type: 'button',
      class: 'btn',
      onclick: () => mount(root, original, { ...opts, practice: false, original: null }),
    }, retry || practice ? '↺ Start over' : '↻ Try again');

    // Retry mistakes: only what was missed, as a practice round.
    const retryBtn = retry && el('button', {
      type: 'button',
      class: 'btn primary',
      onclick: () => mount(root, { ...challenge, content: retry.content }, { ...opts, practice: true, original }),
    }, `↻ Retry mistakes (${retry.count})`);

    root.replaceChildren(
      el('div', { class: 'result card center' },
        practice && el('div', { class: 'practice-label' }, 'Practice round'),
        el('div', { class: 'result-emoji' }, emoji),
        el('h2', {}, text),
        el('div', { class: 'result-score' }, `${score} / ${max}`),
        el('div', { class: 'bar big' }, el('span', { style: `width:${pct}%` })),
        el('p', { class: 'muted' }, practice
          ? `${pct}% correct. Practice rounds don't change your saved score.`
          : `${pct}% correct`),
        el('div', { class: 'actions center' }, retryBtn, startOver, extra)
      )
    );
    if (retryBtn) retryBtn.focus();
  }

  // opts.practice: a "retry mistakes" round (not saved). opts.original: the full challenge.
  function mount(root, challenge, opts = {}) {
    if (canSpeak) speechSynthesis.cancel();
    const render = RENDERERS[challenge.type];
    root.replaceChildren();
    if (!render) {
      root.append(feedback('bad', 'This challenge type is not supported.'));
      return;
    }
    const box = el('div', { class: `player player-${challenge.type}` });
    root.append(box);
    let finished = false;
    render(box, {
      content: challenge.content,
      language: challenge.language || {},
      // retry: { content, count } with only the mistakes, or null when everything was right.
      finish(score, max, retry) {
        if (finished) return;
        finished = true;
        if (canSpeak) speechSynthesis.cancel();
        showResult(root, challenge, score, max, opts, score < max ? retry || null : null);
        if (opts.onFinish && !opts.practice) opts.onFinish(score, max);
      },
    });
  }

  return { mount, RENDERERS };
})();
