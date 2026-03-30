const formationRows = [
  [
    { key: "LST", label: "ST" },
    { key: "RST", label: "ST" }
  ],
  [
    { key: "LM", label: "LM" },
    { key: "LCM", label: "CM" },
    { key: "RCM", label: "CM" },
    { key: "RM", label: "RM" }
  ],
  [
    { key: "LB", label: "LB" },
    { key: "LCB", label: "CB" },
    { key: "RCB", label: "CB" },
    { key: "RB", label: "RB" }
  ],
  [{ key: "GK", label: "GK" }]
];

const slotToFieldKey = {
  1: "GK",
  2: "RB",
  3: "RCB",
  4: "LCB",
  5: "LB",
  6: "RM",
  7: "RCM",
  8: "LCM",
  9: "LM",
  10: "RST",
  11: "LST"
};

const POINTS_PER_CORRECT = 10;
const POINTS_PER_HINT = 5;

const state = {
  playerName: "",
  selectedSeason: "",
  teams: {},
  scoreboard: [],
  activeRound: false,
  roundScore: 0,
  correctAnswers: 0,
  hintsUsed: 0,
  storageMode: "file",
  answers: {},
  positions: {}
};

const gameForm = document.querySelector("#game-form");
const playerNameInput = document.querySelector("#player-name");
const seasonSelect = document.querySelector("#season-select");
const startRoundButton = document.querySelector("#start-round");
const finishRoundButton = document.querySelector("#finish-round");
const pitch = document.querySelector("#pitch");
const leaderboard = document.querySelector("#leaderboard");
const roundSummary = document.querySelector("#round-summary");
const roundPointsValue = document.querySelector("#round-points");
const correctAnswersValue = document.querySelector("#correct-answers");
const hintsUsedValue = document.querySelector("#hints-used");
const storageBadge = document.querySelector("#storage-badge");

function normalizeName(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[''.’]/g, "")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function getAnswerMap(season) {
  const entries = state.teams[season] || [];
  return entries.reduce((accumulator, item) => {
    accumulator[slotToFieldKey[item.slot]] = item.player;
    return accumulator;
  }, {});
}

function getRowClass(index) {
  if (index === 0) return "row-attack";
  if (index === 1) return "row-midfield";
  if (index === 2) return "row-defense";
  return "row-gk";
}

function buildPitch() {
  pitch.innerHTML = `
    <div class="pitch-outline"></div>
    <div class="halfway-line"></div>
    <div class="center-circle"></div>
    <div class="center-dot"></div>
    <div class="penalty-area top"></div>
    <div class="penalty-area bottom"></div>
    <div class="goal-area top"></div>
    <div class="goal-area bottom"></div>
  `;

  const formationLayer = document.createElement("div");
  formationLayer.className = "formation-layer";

  formationRows.forEach((row, rowIndex) => {
    const rowElement = document.createElement("div");
    rowElement.className = `line-row ${getRowClass(rowIndex)}`;

    row.forEach((position) => {
      const card = document.createElement("section");
      card.className = "position-card";
      card.dataset.position = position.key;
      card.innerHTML = `
        <div class="position-label">${position.label}</div>
        <input type="text" data-position="${position.key}" autocomplete="off" spellcheck="false" disabled />
        <div class="answer-mask" data-mask="${position.key}"></div>
        <div class="position-actions">
          <button type="button" class="secondary-button check-button" data-check="${position.key}" disabled>Check</button>
          <button type="button" class="secondary-button hint-button" data-hint="${position.key}" disabled>Hint -5</button>
        </div>
        <p class="feedback" data-feedback="${position.key}"></p>
      `;
      rowElement.appendChild(card);
    });

    formationLayer.appendChild(rowElement);
  });

  pitch.appendChild(formationLayer);

  pitch.addEventListener("click", handlePitchClick);
  pitch.addEventListener("keydown", handlePitchKeydown);
}

function buildMask(answer, revealedIndices = new Set(), solved = false) {
  return [...answer]
    .map((character, index) => {
      if (character === " ") {
        return "&nbsp;&nbsp;";
      }

      if (/^[A-Za-z]$/i.test(character)) {
        return solved || revealedIndices.has(index) ? character : "_";
      }

      return character;
    })
    .join(" ");
}

function setFeedback(position, message, tone = "") {
  const feedback = document.querySelector(`[data-feedback="${position}"]`);
  feedback.textContent = message;
  feedback.dataset.tone = tone;
}

function renderMask(position) {
  const positionState = state.positions[position];
  const mask = document.querySelector(`[data-mask="${position}"]`);
  mask.innerHTML = buildMask(positionState.answer, positionState.revealedIndices, positionState.solved);
}

function updateHud() {
  roundPointsValue.textContent = String(state.roundScore);
  correctAnswersValue.textContent = `${state.correctAnswers}/11`;
  hintsUsedValue.textContent = String(state.hintsUsed);
}

function getPositionState(position) {
  return state.positions[position];
}

function setCardState(position) {
  const positionState = getPositionState(position);
  const card = document.querySelector(`.position-card[data-position="${position}"]`);
  const input = card.querySelector("input");
  const checkButton = card.querySelector(".check-button");
  const hintButton = card.querySelector(".hint-button");

  card.classList.toggle("is-correct", positionState.status === "correct");
  card.classList.toggle("is-wrong", positionState.status === "wrong");

  input.disabled = !state.activeRound || positionState.solved;
  checkButton.disabled = !state.activeRound || positionState.solved;
  hintButton.disabled =
    !state.activeRound ||
    positionState.solved ||
    state.roundScore < POINTS_PER_HINT ||
    positionState.revealedIndices.size >= [...positionState.answer].filter((char) => /^[A-Za-z]$/i.test(char)).length;
}

function renderAllPositionStates() {
  Object.keys(state.positions).forEach((position) => {
    renderMask(position);
    setCardState(position);
  });
}

function populateSeasonOptions() {
  const seasons = Object.keys(state.teams);
  seasonSelect.innerHTML = [
    '<option value="">Choose a season</option>',
    ...seasons.map((season) => `<option value="${season}">Manchester United ${season}</option>`)
  ].join("");
}

function renderLeaderboard() {
  if (!state.scoreboard.length) {
    leaderboard.innerHTML = '<p class="empty-state">No saved scores yet. Start the board with the first completed round.</p>';
    return;
  }

  leaderboard.innerHTML = state.scoreboard
    .map(
      (player, index) => `
        <article class="leaderboard-card">
          <div class="leaderboard-header">
            <strong>#${index + 1} ${player.name}</strong>
            <span>${player.totalScore} pts</span>
          </div>
          <div class="leaderboard-meta">
            <span>Best round: ${player.bestRound}</span>
            <span>Games: ${player.gamesPlayed}</span>
          </div>
          <div class="leaderboard-meta">
            <span>Last season: ${player.lastSeason}</span>
            <span>${new Date(player.updatedAt).toLocaleDateString()}</span>
          </div>
        </article>
      `
    )
    .join("");
}

function resetRoundState() {
  state.roundScore = 0;
  state.correctAnswers = 0;
  state.hintsUsed = 0;
  state.positions = {};

  Object.entries(state.answers).forEach(([position, answer]) => {
    state.positions[position] = {
      answer,
      solved: false,
      status: "",
      revealedIndices: new Set()
    };
  });

  roundSummary.classList.add("hidden");
  roundSummary.innerHTML = "";
  updateHud();
  renderAllPositionStates();

  document.querySelectorAll(".position-card input").forEach((input) => {
    input.value = "";
  });
}

function startRound() {
  state.playerName = playerNameInput.value.trim();
  state.selectedSeason = seasonSelect.value;

  if (!state.playerName || !state.selectedSeason) {
    window.alert("Enter your name and choose a season first.");
    return;
  }

  state.answers = getAnswerMap(state.selectedSeason);
  state.activeRound = true;
  pitch.classList.remove("disabled");
  finishRoundButton.disabled = false;

  resetRoundState();
}

function checkPosition(position) {
  if (!state.activeRound) {
    return;
  }

  const positionState = getPositionState(position);
  const input = document.querySelector(`input[data-position="${position}"]`);
  const guessed = input.value.trim();

  if (!guessed) {
    setFeedback(position, "Type a name first.", "neutral");
    return;
  }

  if (normalizeName(guessed) === normalizeName(positionState.answer)) {
    if (!positionState.solved) {
      state.roundScore += POINTS_PER_CORRECT;
      state.correctAnswers += 1;
    }

    positionState.solved = true;
    positionState.status = "correct";
    [...positionState.answer].forEach((character, index) => {
      if (/^[A-Za-z]$/i.test(character)) {
        positionState.revealedIndices.add(index);
      }
    });

    setFeedback(position, `Correct. +${POINTS_PER_CORRECT} points.`, "correct");
    updateHud();
  } else {
    positionState.status = "wrong";
    setFeedback(position, "Wrong. Try again.", "wrong");
  }

  renderMask(position);
  setCardState(position);
  refreshHintButtons();
}

function revealNextHint(position) {
  if (!state.activeRound) {
    return;
  }

  const positionState = getPositionState(position);

  if (positionState.solved) {
    return;
  }

  if (state.roundScore < POINTS_PER_HINT) {
    setFeedback(position, "You need 5 points for a hint.", "neutral");
    return;
  }

  const nextHiddenIndex = [...positionState.answer].findIndex(
    (character, index) => /^[A-Za-z]$/i.test(character) && !positionState.revealedIndices.has(index)
  );

  if (nextHiddenIndex === -1) {
    setFeedback(position, "All available letters are already revealed.", "neutral");
    return;
  }

  positionState.revealedIndices.add(nextHiddenIndex);
  state.roundScore -= POINTS_PER_HINT;
  state.hintsUsed += 1;

  renderMask(position);
  updateHud();
  setFeedback(position, `Hint used. -${POINTS_PER_HINT} points.`, "neutral");
  refreshHintButtons();
}

function refreshHintButtons() {
  Object.keys(state.positions).forEach((position) => {
    setCardState(position);
  });
}

function revealMissedAnswers() {
  Object.entries(state.positions).forEach(([position, positionState]) => {
    const input = document.querySelector(`input[data-position="${position}"]`);

    if (!positionState.solved) {
      positionState.status = "wrong";
      positionState.solved = true;
      setFeedback(position, `Answer: ${positionState.answer}`, "wrong");
    }

    input.disabled = true;
    renderMask(position);
    setCardState(position);
  });
}

async function finishRound(event) {
  event.preventDefault();

  if (!state.activeRound) {
    return;
  }

  state.activeRound = false;
  finishRoundButton.disabled = true;
  pitch.classList.add("disabled");

  revealMissedAnswers();

  const response = await fetch("/api/scores", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      playerName: state.playerName,
      season: state.selectedSeason,
      roundScore: state.roundScore
    })
  });

  const payload = await response.json();

  if (!response.ok) {
    window.alert(payload.error || "Could not save score.");
    return;
  }

  state.scoreboard = payload.players;
  renderLeaderboard();

  roundSummary.classList.remove("hidden");
  roundSummary.innerHTML = `
    <strong>${state.roundScore} pts</strong>
    <p>${state.playerName} finished ${state.selectedSeason} with ${state.correctAnswers} correct answers and ${state.hintsUsed} hints used.</p>
  `;
}

function handlePitchClick(event) {
  const hintButton = event.target.closest("[data-hint]");
  if (hintButton) {
    revealNextHint(hintButton.dataset.hint);
    return;
  }

  const checkButton = event.target.closest("[data-check]");
  if (checkButton) {
    checkPosition(checkButton.dataset.check);
  }
}

function handlePitchKeydown(event) {
  if (event.key !== "Enter") {
    return;
  }

  const input = event.target.closest("input[data-position]");
  if (!input) {
    return;
  }

  event.preventDefault();
  checkPosition(input.dataset.position);
}

async function loadApp() {
  buildPitch();

  const [gameResponse, scoresResponse] = await Promise.all([
    fetch("/api/game-data"),
    fetch("/api/scores")
  ]);

  const gamePayload = await gameResponse.json();
  const scoresPayload = await scoresResponse.json();

  state.teams = gamePayload.teams || {};
  state.storageMode = gamePayload.storageMode || "file";
  state.scoreboard = scoresPayload.players || [];

  storageBadge.textContent =
    state.storageMode === "postgres" ? "Permanent database scores" : "Temporary file scores";

  populateSeasonOptions();
  renderLeaderboard();
  updateHud();
}

startRoundButton.addEventListener("click", startRound);
gameForm.addEventListener("submit", finishRound);
loadApp();
