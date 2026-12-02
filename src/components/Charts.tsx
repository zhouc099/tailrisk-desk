import React from 'react';
import type { ClmmRiskPlan, OhlcvCandle, SlippageCurvePoint } from '../lib/types.ts';

export const SlippageCurveChart: React.FC<{
  points: SlippageCurvePoint[];
  targetBps: number;
  selectedTradeUsd: number;
}> = ({ points, targetBps, selectedTradeUsd }) => {
  if (!points.length) return null;
  const W = 620;
  const H = 240;
  const pad = { l: 54, r: 22, t: 20, b: 36 };
  const innerW = W - pad.l - pad.r;
  const innerH = H - pad.t - pad.b;

  const maxBps = Math.max(
    targetBps * 1.4,
    ...points.map((p) => Math.max(p.bestSinglePoolBps, p.smartSplitBps)),
    60,
  );

  const xPos = (idx: number) => pad.l + (idx / Math.max(1, points.length - 1)) * innerW;
  const yPos = (bps: number) => pad.t + innerH - (Math.min(bps, maxBps) / maxBps) * innerH;

  const singlePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xPos(i).toFixed(1)} ${yPos(p.bestSinglePoolBps).toFixed(1)}`)
    .join(' ');

  const splitPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xPos(i).toFixed(1)} ${yPos(p.smartSplitBps).toFixed(1)}`)
    .join(' ');

  const targetY = yPos(targetBps);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
      {[0, 0.25, 0.5, 0.75, 1].map((f) => {
        const y = pad.t + innerH * (1 - f);
        const label = Math.round(maxBps * f);
        return (
          <g key={f}>
            <line x1={pad.l} y1={y} x2={W - pad.r} y2={y} stroke="#1f2e48" strokeWidth="1" />
            <text x={pad.l - 8} y={y + 4} textAnchor="end" fill="#667899" fontSize="11" fontFamily="monospace">
              {label}
            </text>
          </g>
        );
      })}

      {/* Target slippage threshold line */}
      <line
        x1={pad.l}
        y1={targetY}
        x2={W - pad.r}
        y2={targetY}
        stroke="#f59e0b"
        strokeWidth="1.4"
        strokeDasharray="5 4"
      />
      <text x={W - pad.r} y={targetY - 5} textAnchor="end" fill="#f59e0b" fontSize="10.5" fontWeight="700">
        Target Cap ({targetBps} bps)
      </text>

      {/* Curves */}
      <path d={singlePath} fill="none" stroke="#9945ff" strokeWidth="2.5" strokeLinecap="round" />
      <path d={splitPath} fill="none" stroke="#14f195" strokeWidth="2.8" strokeLinecap="round" />

      {/* Points & X-axis labels */}
      {points.map((p, i) => {
        const x = xPos(i);
        const isNearSelected = Math.abs(p.tradeUsd - selectedTradeUsd) / Math.max(1, selectedTradeUsd) < 0.2;
        return (
          <g key={p.tradeUsd}>
            <circle
              cx={x}
              cy={yPos(p.bestSinglePoolBps)}
              r={isNearSelected ? 5 : 3.2}
              fill="#9945ff"
            />
            <circle
              cx={x}
              cy={yPos(p.smartSplitBps)}
              r={isNearSelected ? 5.5 : 3.5}
              fill="#14f195"
              stroke={isNearSelected ? '#ffffff' : 'none'}
              strokeWidth="1.5"
            />
            <text x={x} y={H - 12} textAnchor="middle" fill="#93a4c3" fontSize="11" fontFamily="monospace">
              ${p.tradeUsd >= 1000 ? `${p.tradeUsd / 1000}k` : p.tradeUsd}
            </text>
          </g>
        );
      })}

      {/* Legend */}
      <circle cx={pad.l + 8} cy={12} r="4" fill="#14f195" />
      <text x={pad.l + 18} y={16} fill="#cbd5e1" fontSize="11">Smart Multi-Pool Split (bps)</text>
      <circle cx={pad.l + 195} cy={12} r="4" fill="#9945ff" />
      <text x={pad.l + 205} y={16} fill="#cbd5e1" fontSize="11">Best Single Pool (bps)</text>
    </svg>
  );
};

export const ClmmPayoffChart: React.FC<{ plan: ClmmRiskPlan }> = ({ plan }) => {
  const pts = plan.curvePoints;
  if (!pts.length) return null;
  const W = 620;
  const H = 250;
  const pad = { l: 62, r: 20, t: 22, b: 36 };
  const innerW = W - pad.l - pad.r;
  const innerH = H - pad.t - pad.b;

  const allVals = pts.flatMap((p) => [p.lpValueUsd, p.hodlValueUsd]);
  const minVal = Math.min(...allVals) * 0.92;
  const maxVal = Math.max(...allVals) * 1.05;
  const span = Math.max(1, maxVal - minVal);

  const minMove = pts[0].movePct;
  const maxMove = pts[pts.length - 1].movePct;

  const xPos = (movePct: number) => pad.l + ((movePct - minMove) / (maxMove - minMove)) * innerW;
  const yPos = (val: number) => pad.t + innerH - ((val - minVal) / span) * innerH;

  const lowerMove = ((plan.minPrice / plan.spotPrice) - 1) * 100;
  const upperMove = ((plan.maxPrice / plan.spotPrice) - 1) * 100;
  const xMinRange = Math.max(pad.l, Math.min(W - pad.r, xPos(lowerMove)));
  const xMaxRange = Math.max(pad.l, Math.min(W - pad.r, xPos(upperMove)));

  const hodlPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xPos(p.movePct).toFixed(1)} ${yPos(p.hodlValueUsd).toFixed(1)}`)
    .join(' ');
  const lpPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xPos(p.movePct).toFixed(1)} ${yPos(p.lpValueUsd).toFixed(1)}`)
    .join(' ');

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
      {/* Active CLMM Range Band */}
      <rect
        x={xMinRange}
        y={pad.t}
        width={Math.max(2, xMaxRange - xMinRange)}
        height={innerH}
        fill="rgba(20, 241, 149, 0.09)"
      />
      <line x1={xMinRange} y1={pad.t} x2={xMinRange} y2={pad.t + innerH} stroke="#14f195" strokeDasharray="4 4" strokeWidth="1.2" />
      <line x1={xMaxRange} y1={pad.t} x2={xMaxRange} y2={pad.t + innerH} stroke="#14f195" strokeDasharray="4 4" strokeWidth="1.2" />

      {/* Horizontal grid */}
      {[0, 0.25, 0.5, 0.75, 1].map((f) => {
        const y = pad.t + innerH * (1 - f);
        const val = minVal + span * f;
        return (
          <g key={f}>
            <line x1={pad.l} y1={y} x2={W - pad.r} y2={y} stroke="#1f2e48" strokeWidth="1" />
            <text x={pad.l - 8} y={y + 4} textAnchor="end" fill="#667899" fontSize="11" fontFamily="monospace">
              ${val >= 1000 ? `${(val / 1000).toFixed(1)}k` : Math.round(val)}
            </text>
          </g>
        );
      })}

      {/* 0% Spot Vertical */}
      <line x1={xPos(0)} y1={pad.t} x2={xPos(0)} y2={pad.t + innerH} stroke="#38bdf8" strokeWidth="1.2" strokeDasharray="3 3" />

      {/* HODL vs CLMM LP Curves */}
      <path d={hodlPath} fill="none" stroke="#93a4c3" strokeWidth="2.2" strokeDasharray="6 4" />
      <path d={lpPath} fill="none" stroke="#14f195" strokeWidth="2.8" strokeLinecap="round" />

      {/* X axis ticks */}
      {[-60, -40, -20, 0, 20, 40, 60, 80, 100].map((m) => (
        <text key={m} x={xPos(m)} y={H - 12} textAnchor="middle" fill={m === 0 ? '#38bdf8' : '#93a4c3'} fontSize="11" fontFamily="monospace">
          {m > 0 ? `+${m}%` : `${m}%`}
        </text>
      ))}

      {/* Legend */}
      <line x1={pad.l} y1={12} x2={pad.l + 18} y2={12} stroke="#14f195" strokeWidth="3" />
      <text x={pad.l + 24} y={16} fill="#cbd5e1" fontSize="11">CLMM LP Value</text>
      <line x1={pad.l + 135} y1={12} x2={pad.l + 153} y2={12} stroke="#93a4c3" strokeWidth="2" strokeDasharray="4 3" />
      <text x={pad.l + 159} y={16} fill="#cbd5e1" fontSize="11">Initial HODL</text>
      <rect x={pad.l + 252} y={7} width="12" height="10" fill="rgba(20, 241, 149, 0.25)" stroke="#14f195" strokeWidth="1" />
      <text x={pad.l + 270} y={16} fill="#cbd5e1" fontSize="11">Active Fee Range</text>
    </svg>
  );
};

export const OhlcvSparkline: React.FC<{ candles: OhlcvCandle[]; minPrice: number; maxPrice: number }> = ({
  candles,
  minPrice,
  maxPrice,
}) => {
  if (candles.length < 2) {
    return <div className="muted" style={{ fontSize: 12.5 }}>Hourly OHLCV history unavailable for this pool.</div>;
  }
  const sorted = [...candles].sort((a, b) => a.timestamp - b.timestamp);
  const W = 540;
  const H = 135;
  const pad = { l: 10, r: 10, t: 14, b: 14 };
  const closes = sorted.map((c) => c.close);
  const lo = Math.min(...closes, minPrice * 0.99);
  const hi = Math.max(...closes, maxPrice * 1.01);
  const span = Math.max(1e-12, hi - lo);
  const xPos = (i: number) => pad.l + (i / (sorted.length - 1)) * (W - pad.l - pad.r);
  const yPos = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - (v - lo) / span);

  const line = sorted.map((c, i) => `${i === 0 ? 'M' : 'L'} ${xPos(i).toFixed(1)} ${yPos(c.close).toFixed(1)}`).join(' ');
  const yMin = yPos(minPrice);
  const yMax = yPos(maxPrice);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
      <rect
        x={pad.l}
        y={Math.min(yMin, yMax)}
        width={W - pad.l - pad.r}
        height={Math.max(2, Math.abs(yMin - yMax))}
        fill="rgba(20, 241, 149, 0.1)"
      />
      <line x1={pad.l} y1={yMax} x2={W - pad.r} y2={yMax} stroke="#14f195" strokeDasharray="4 4" strokeWidth="1" />
      <line x1={pad.l} y1={yMin} x2={W - pad.r} y2={yMin} stroke="#14f195" strokeDasharray="4 4" strokeWidth="1" />
      <path d={line} fill="none" stroke="#38bdf8" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
};
