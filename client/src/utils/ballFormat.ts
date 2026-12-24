import type { Ball } from '../types/match';

export function formatDeliveryBadge(ball: Ball): string {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') {
    return ball.extras > 1 ? `WD+${ball.extras - 1}` : 'WD';
  }
  if (ball.extraType === 'no-ball') {
    return ball.runsOffBat > 0 ? `NB+${ball.runsOffBat}` : 'NB';
  }
  if (ball.extraType === 'leg-bye') {
    return `${ball.extras}LB`;
  }
  if (ball.extraType === 'bye') {
    return `${ball.extras}B`;
  }
  if (ball.extraType === 'penalty') {
    return `${ball.extras}P`;
  }
  if (ball.totalRuns === 0) return '•';
  return String(ball.totalRuns);
}

export function getBallBadgeTone(ball: Ball): string {
  if (ball.isWicket) {
    return 'bg-seam-600 text-white ring-seam-600/30';
  }
  if (ball.runsOffBat === 6) {
    return 'bg-amber-500 text-slate-950 ring-amber-400/50';
  }
  if (ball.runsOffBat === 4) {
    return 'bg-pitch-800 text-white ring-pitch-700/40';
  }
  if (ball.extraType === 'wide' || ball.extraType === 'no-ball') {
    return 'bg-sky-100 text-sky-900 ring-sky-300';
  }
  if (ball.totalRuns === 0) {
    return 'bg-slate-200 text-slate-700 ring-slate-300';
  }
  return 'bg-emerald-100 text-pitch-900 ring-emerald-300';
}

function formatDismissal(dismissalType: Ball['dismissalType']): string {
  return dismissalType
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function formatDeliverySummary(ball: Ball): string {
  if (ball.isWicket) {
    const method =
      ball.dismissalType !== 'none' ? ` — ${formatDismissal(ball.dismissalType)}` : '';
    return `Wicket!${method}`;
  }
  if (ball.extraType === 'wide') {
    return `Wide ball (+${ball.totalRuns} ${ball.totalRuns === 1 ? 'run' : 'runs'})`;
  }
  if (ball.extraType === 'no-ball') {
    const batPart = ball.runsOffBat > 0 ? `, ${ball.runsOffBat} off the bat` : '';
    return `No-ball (+${ball.extras} extra${batPart})`;
  }
  if (ball.extraType === 'leg-bye') {
    return `${ball.extras} leg ${ball.extras === 1 ? 'bye' : 'byes'}`;
  }
  if (ball.extraType === 'bye') {
    return `${ball.extras} ${ball.extras === 1 ? 'bye' : 'byes'}`;
  }
  if (ball.extraType === 'penalty') {
    return `Penalty (+${ball.extras} runs)`;
  }
  if (ball.runsOffBat === 6) return 'SIX! Over the boundary';
  if (ball.runsOffBat === 4) return 'FOUR! Boundary';
  if (ball.runsOffBat === 0) return 'Dot ball';
  return `${ball.runsOffBat} ${ball.runsOffBat === 1 ? 'run' : 'runs'}`;
}

export function formatOverBall(ball: Ball): string {
  return `${ball.over}.${ball.ball}`;
}

export function formatInningsLabel(innings: number): string {
  if (innings === 1) return '1st Innings';
  if (innings === 2) return '2nd Innings';
  if (innings === 3) return '3rd Innings';
  return `${innings}th Innings`;
}

export function formatBallTime(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}
