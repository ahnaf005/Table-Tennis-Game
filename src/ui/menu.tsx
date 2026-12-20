// Menu screens in React + MUI: main menu (match settings, paddle and ball), pause,
// and game over. Only the menu uses React; the HUD and debug panel are plain DOM.
import { useState, type CSSProperties, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Box,
  Button,
  createTheme,
  Divider,
  Paper,
  Slider,
  Stack,
  ThemeProvider,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import '@fontsource/roboto/latin-400.css';
import '@fontsource/roboto/latin-500.css';
import '@fontsource/roboto/latin-700.css';
import '@fontsource/roboto/latin-900-italic.css';
import { BALL_STYLE, PADDLE_STYLE, type BallId, type BallStyle, type PaddleId } from '../game/gear';

export interface MenuChoice {
  difficulty: string;
  bestOf: number;
  /** Assist level 0..1. */
  assist: number;
  /** Mouse sensitivity (m of paddle travel per pixel). */
  sensitivity: number;
  paddle: PaddleId;
  ball: BallId;
  /** Sound volume 0..1. */
  volume: number;
}

export interface MenuCallbacks {
  /** A setting changed (apply, preview and save it). */
  onChange(choice: MenuChoice): void;
  onStart(choice: MenuChoice): void;
  onPractice(choice: MenuChoice): void;
  onResume(): void;
  onQuit(): void;
  /** Show or hide the debug panel; returns whether it is now shown. */
  onToggleDebug(): boolean;
}

export interface Menu {
  /** Show the main menu with these settings selected. */
  showMenu(current: MenuChoice): void;
  showPause(): void;
  showGameOver(title: string, detail: string): void;
  hide(): void;
}

export const SENS_MIN = 0.001;
export const SENS_MAX = 0.005;

const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: '#f0468a' },
    background: { paper: '#141a26' },
    text: { secondary: '#a3aec4' },
  },
  shape: { borderRadius: 10 },
  typography: { button: { textTransform: 'none', fontWeight: 700 } },
  components: {
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } }, // no gray elevation tint
    MuiToggleButton: {
      styleOverrides: { root: { padding: '5px 8px', fontWeight: 500, '&.Mui-selected, &.Mui-selected:hover': { color: '#fff', backgroundColor: '#f0468a59' } } },
    },
  },
});

const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');

/** CSS background that pictures a ball's look. */
const ballCss = ({ base, mark, pattern }: BallStyle): string =>
  pattern === 'halves'
    ? `linear-gradient(90deg, ${mark} 50%, ${base} 50%)`
    : pattern === 'stripes'
      ? `repeating-linear-gradient(90deg, ${mark} 0 5px, ${base} 5px 11px)`
      : `linear-gradient(${base} 42%, ${mark} 42% 58%, ${base} 58%)`;

const PaddlePicture = ({ id }: { id: PaddleId }) => (
  <i className="paddle-pic" style={{ '--rubber': hex(PADDLE_STYLE[id].back), '--wood': hex(PADDLE_STYLE[id].wood) } as CSSProperties} />
);
const BallPicture = ({ id }: { id: BallId }) => <i className="ball-pic" style={{ background: ballCss(BALL_STYLE[id]) }} />;

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Stack direction="row" sx={{ alignItems: 'center', gap: 2, minHeight: 34 }}>
      <Typography variant="body2" sx={{ width: 78, flexShrink: 0, color: 'text.secondary' }}>
        {label}
      </Typography>
      {children}
    </Stack>
  );
}

interface Option<T> {
  value: T;
  label: string;
  picture?: ReactNode;
}

/** Pick exactly one of a few options. */
function Choice<T extends string | number>(p: { label: string; options: Option<T>[]; value: T; onChange: (v: T) => void }) {
  return (
    <ToggleButtonGroup
      exclusive
      fullWidth
      color="primary"
      aria-label={p.label}
      value={p.value}
      onChange={(_, v: T | null) => v !== null && p.onChange(v)} // null: clicked the selected one
    >
      {p.options.map((o) => (
        <ToggleButton key={o.value} value={o.value}>
          {o.picture ? (
            <Stack sx={{ alignItems: 'center', gap: 0.75, py: 0.25, color: 'text.primary', fontSize: 13 }}>
              {o.picture}
              {o.label}
            </Stack>
          ) : (
            o.label
          )}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

function Range(p: { label: string; min: number; max: number; step: number; value: number; format: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <Row label={p.label}>
      <Slider size="small" aria-label={p.label} min={p.min} max={p.max} step={p.step} value={p.value} onChange={(_, v) => p.onChange(v as number)} />
      <Typography variant="body2" sx={{ width: 74, flexShrink: 0, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
        {p.format(p.value)}
      </Typography>
    </Row>
  );
}

const percent = (v: number) => `${Math.round(v * 100)}%`;

function Screen({ children, width }: { children: ReactNode; width: number }) {
  return (
    <Paper elevation={12} className="card" sx={{ width, px: 3.5, py: 2.5 }}>
      {children}
    </Paper>
  );
}

function DebugButton({ open, onToggle }: { open: boolean; onToggle: () => boolean }) {
  const [shown, setShown] = useState(open);
  return (
    <Button size="small" color="inherit" sx={{ color: 'text.secondary', fontWeight: 400 }} onClick={() => setShown(onToggle())}>
      {shown ? 'Hide debug panel' : 'Debug panel'}
    </Button>
  );
}

function MainMenu({ difficulties, initial, cb, debug }: { difficulties: string[]; initial: MenuChoice; cb: MenuCallbacks; debug: ReactNode }) {
  const [choice, setChoice] = useState(initial);
  const set = (patch: Partial<MenuChoice>) => {
    const next = { ...choice, ...patch };
    setChoice(next);
    cb.onChange(next);
  };
  return (
    <Screen width={480}>
      <Typography variant="h4" component="h1" sx={{ textAlign: 'center', fontWeight: 900, fontStyle: 'italic', letterSpacing: 1, mb: 1.5 }}>
        TABLE TENNIS
      </Typography>
      <Stack sx={{ gap: 0.75 }}>
        <Row label="Difficulty">
          <Choice
            label="Difficulty"
            options={difficulties.map((d) => ({ value: d, label: d[0].toUpperCase() + d.slice(1) }))}
            value={choice.difficulty}
            onChange={(difficulty) => set({ difficulty })}
          />
        </Row>
        <Row label="Match">
          <Choice
            label="Match"
            options={[
              { value: 1, label: '1 game' },
              { value: 3, label: 'Best of 3' },
              { value: 5, label: 'Best of 5' },
            ]}
            value={choice.bestOf}
            onChange={(bestOf) => set({ bestOf })}
          />
        </Row>
        <Range label="Assist" min={0} max={1} step={0.05} value={choice.assist} format={percent} onChange={(assist) => set({ assist })} />
        <Range
          label="Sensitivity"
          min={SENS_MIN}
          max={SENS_MAX}
          step={0.0001}
          value={choice.sensitivity}
          format={(v) => `${(v * 1000).toFixed(1)} mm/px`}
          onChange={(sensitivity) => set({ sensitivity })}
        />
        <Range label="Sound" min={0} max={1} step={0.05} value={choice.volume} format={(v) => (v ? percent(v) : 'Off')} onChange={(volume) => set({ volume })} />
      </Stack>
      <Divider sx={{ my: 1.25, fontSize: 14, color: 'text.secondary' }}>Paddle</Divider>
      <Choice
        label="Paddle"
        options={(Object.keys(PADDLE_STYLE) as PaddleId[]).map((id) => ({ value: id, label: PADDLE_STYLE[id].name, picture: <PaddlePicture id={id} /> }))}
        value={choice.paddle}
        onChange={(paddle) => set({ paddle })}
      />
      <Typography variant="body2" sx={{ textAlign: 'center', mt: 0.75 }}>
        {PADDLE_STYLE[choice.paddle].blurb}
      </Typography>
      <Divider sx={{ my: 1.25, fontSize: 14, color: 'text.secondary' }}>Ball</Divider>
      <Choice
        label="Ball"
        options={(Object.keys(BALL_STYLE) as BallId[]).map((id) => ({ value: id, label: BALL_STYLE[id].name, picture: <BallPicture id={id} /> }))}
        value={choice.ball}
        onChange={(ball) => set({ ball })}
      />
      <Stack direction="row" sx={{ gap: 1.5, mt: 2 }}>
        <Button fullWidth size="large" variant="contained" onClick={() => cb.onStart(choice)}>
          Start match
        </Button>
        <Button fullWidth size="large" variant="outlined" onClick={() => cb.onPractice(choice)}>
          Practice
        </Button>
      </Stack>
      <Typography variant="caption" component="p" sx={{ mt: 1.5, textAlign: 'center', color: 'text.secondary' }}>
        Move: mouse · Topspin: hold left · Slice: hold right · Face angle: wheel · Serve: left click to toss · Pause: Esc
      </Typography>
      <Box sx={{ textAlign: 'center' }}>{debug}</Box>
    </Screen>
  );
}

/** Pause and game over: a title, an optional line, and buttons. */
function Message({ title, detail, children }: { title: string; detail?: string; children: ReactNode }) {
  return (
    <Screen width={360}>
      <Stack sx={{ gap: 1.5, textAlign: 'center' }}>
        <Typography variant="h5" component="h2" sx={{ fontWeight: 700 }}>
          {title}
        </Typography>
        {detail && <Typography sx={{ color: 'text.secondary' }}>{detail}</Typography>}
        {children}
      </Stack>
    </Screen>
  );
}

export function createMenu(parent: HTMLElement, difficulties: string[], cb: MenuCallbacks): Menu {
  const el = document.createElement('div');
  el.className = 'screen hidden';
  parent.appendChild(el);
  const root = createRoot(el);
  let debugOpen = false;
  const toggleDebug = () => (debugOpen = cb.onToggleDebug());
  let key = 0; // a new key per screen: it starts from the settings passed in, not from its last state

  function show(screen: ReactNode) {
    root.render(
      <ThemeProvider theme={theme} key={++key}>
        {screen}
      </ThemeProvider>,
    );
    el.classList.remove('hidden');
  }
  const debugButton = () => <DebugButton open={debugOpen} onToggle={toggleDebug} />;

  return {
    showMenu: (current) => show(<MainMenu difficulties={difficulties} initial={current} cb={cb} debug={debugButton()} />),
    showPause: () =>
      show(
        <Message title="Paused">
          <Button size="large" variant="contained" onClick={cb.onResume}>
            Resume
          </Button>
          <Button variant="outlined" onClick={cb.onQuit}>
            Quit to menu
          </Button>
          <Box>{debugButton()}</Box>
        </Message>,
      ),
    showGameOver: (title, detail) =>
      show(
        <Message title={title} detail={detail}>
          <Button size="large" variant="contained" onClick={cb.onQuit}>
            Back to menu
          </Button>
        </Message>,
      ),
    hide() {
      el.classList.add('hidden');
      root.render(null);
    },
  };
}
