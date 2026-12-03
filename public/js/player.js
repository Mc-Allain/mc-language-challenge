/*
 * Plays a challenge. One renderer per format in formats.js.
 * Player.mount(root, challenge, { onFinish(score, max), resultActions(score, max) => [nodes] })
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
  function stepper(box, items, renderItem, ctx) {
    const total = items.length;
    let index = 0;
    let score = 0;
    const counter = el('span', { class: 'step-count' });
    const fill = el('span');
    const stage = el('div', { class: 'stage' });
    box.append(el('div', { class: 'step-head' }, counter, el('div', { class: 'bar' }, fill)), stage);

    function show() {
      if (index >= total) return ctx.finish(score, total);
      counter.textContent = `${index + 1} / ${total}`;
      fill.style.width = `${(index / total) * 100}%`;
      stage.replaceChildren();
      renderItem(stage, items[index], {
        correct() {
          score++;
        },
        next() {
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
  function renderParts(parts, blanks) {
    return parts.map((p) => {
      if (p.t === 'text') return document.createTextNode(p.v);
      const size = Math.max(4, ...p.answers.map((a) => a.length)) + 1;
      const input = el('input', { class: 'blank', size, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Missing word' });
      blanks.push({ input, answers: p.answers });
      return input;
    });
  }

  function gradeBlanks(blanks) {
    let score = 0;
    for (const b of blanks) {
      const r = F.check(b.input.value, b.answers);
      b.input.readOnly = true;
      if (r.status === 'wrong') {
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

  // "Check answers" button for challenges answered all at once.
  function checkFooter(container, grade, ctx) {
    const btn = el('button', { type: 'button', class: 'btn primary' }, 'Check answers');
    const foot = el('div', { class: 'actions check-footer' }, btn);
    btn.addEventListener('click', () => {
      const { score, max } = grade();
      const finish = el('button', { type: 'button', class: 'btn primary', onclick: () => ctx.finish(score, max) }, 'See results →');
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

  function gradeQuestions(qs) {
    const results = qs.map((q) => q.grade());
    return { score: results.filter(Boolean).length, max: qs.length };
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

  function speak(text, code, rate) {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    if (code) u.lang = code;
    const v = pickVoice(code);
    if (v) u.voice = v;
    u.rate = rate;
    speechSynthesis.speak(u);
  }

  /* ---------- renderers (one per format) ---------- */

  const RENDERERS = {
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
      const meanings = [...new Set(all.map((i) => i.back))];
      stepper(box, shuffle(all), (stage, item, step) => {
        const options = shuffle([item.back, ...shuffle(meanings.filter((m) => m !== item.back)).slice(0, 3)]);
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
            stage.append(feedback(ok ? 'ok' : 'bad', ok ? '✓ Correct!' : '✗ It means: ', !ok && el('strong', {}, item.back)), el('div', { class: 'actions' }, next));
            next.focus();
          });
          grid.append(b);
        }
        stage.append(el('p', { class: 'muted' }, 'What does this mean?'), el('div', { class: 'prompt-big' }, item.front), grid);
      }, ctx);
    },

    fill_blank(box, ctx) {
      const blanks = [];
      const list = el('ol', { class: 'sentences' }, ctx.content.items.map((it) => el('li', {}, renderParts(it.parts, blanks))));
      box.append(list);
      const btn = checkFooter(box, () => ({ score: gradeBlanks(blanks), max: blanks.length }), ctx);
      enterToNext(blanks, btn);
      if (blanks[0]) blanks[0].input.focus();
    },

    conversation(box, ctx) {
      const blanks = [];
      const speakers = [...new Set(ctx.content.items.map((i) => i.speaker))];
      const chat = el('div', { class: 'chat' },
        ctx.content.items.map((it) =>
          el('div', { class: `bubble-row ${speakers.indexOf(it.speaker) % 2 === 0 ? 'left' : 'right'}` },
            el('div', { class: 'bubble' }, el('div', { class: 'speaker' }, it.speaker), el('div', {}, renderParts(it.parts, blanks)))
          )
        )
      );
      box.append(chat);
      const btn = checkFooter(box, () => ({ score: gradeBlanks(blanks), max: blanks.length }), ctx);
      enterToNext(blanks, btn);
      if (blanks[0]) blanks[0].input.focus();
    },

    multiple_choice(box, ctx) {
      const qs = renderQuestions(box, ctx.content.questions);
      checkFooter(box, () => gradeQuestions(qs), ctx);
    },

    reading(box, ctx) {
      const passage = el('article', { class: 'passage' }, ctx.content.passage.map((p) => el('p', {}, p)));
      const qWrap = el('div', { class: 'reading-questions' });
      box.append(el('div', { class: 'reading-layout' }, passage, qWrap));
      const qs = renderQuestions(qWrap, ctx.content.questions);
      checkFooter(qWrap, () => gradeQuestions(qs), ctx);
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
              )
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

      function done() {
        const score = pairs.length - missed.size;
        const finish = el('button', { type: 'button', class: 'btn primary', onclick: () => ctx.finish(score, pairs.length) }, 'See results →');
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

  function showResult(root, challenge, score, max, opts) {
    const pct = max ? Math.round((score * 100) / max) : 0;
    const [emoji, text] = resultMessage(pct);
    const again = el('button', { type: 'button', class: 'btn', onclick: () => mount(root, challenge, opts) }, '↻ Try again');
    root.replaceChildren(
      el('div', { class: 'result card center' },
        el('div', { class: 'result-emoji' }, emoji),
        el('h2', {}, text),
        el('div', { class: 'result-score' }, `${score} / ${max}`),
        el('div', { class: 'bar big' }, el('span', { style: `width:${pct}%` })),
        el('p', { class: 'muted' }, `${pct}% correct`),
        el('div', { class: 'actions center' }, again, opts.resultActions ? opts.resultActions(score, max) : [])
      )
    );
  }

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
      finish(score, max) {
        if (finished) return;
        finished = true;
        if (canSpeak) speechSynthesis.cancel();
        showResult(root, challenge, score, max, opts);
        if (opts.onFinish) opts.onFinish(score, max);
      },
    });
  }

  return { mount, RENDERERS };
})();
