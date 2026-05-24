import React, { useMemo } from 'react';
import { RadarChart, Radar, PolarGrid, PolarAngleAxis, ResponsiveContainer } from 'recharts';

// AHP weights — must match backend CONFIG.WEIGHTS
const AHP_CRITERIA = {
  target_demographics: {
    label: 'School-Age Children (6–11)',
    icon: '🎒',
    weight: 0.30,
    description: 'Sum of "Pop 06-11" within 500 m buffer',
  },
  surcharge_saturation: {
    label: 'School Saturation',
    icon: '🏫',
    weight: 0.25,
    description: 'Based on classification (Overcrowded/Balanced) of nearest active schools',
  },
  isochrone_accessibility: {
    label: 'Isochrone Accessibility',
    icon: '🚶',
    weight: 0.20,
    description: 'Walkable roads + buffer coverage gap + isochrone gap',
  },
  road_connectivity: {
    label: 'Road Connectivity',
    icon: '🛣️',
    weight: 0.15,
    description: 'Nearest road scored by type (voisinage > secondaire > principale)',
  },
  population_density: {
    label: 'Population Density',
    icon: '👥',
    weight: 0.10,
    description: 'People/km² within 500 m buffer',
  },
};

function gradeStyle(grade) {
  if (!grade) return { color: 'var(--text-muted)', cls: '' };
  const letter = grade[0];
  if (letter === 'A') return { color: 'var(--success)', cls: 'badge-excellent' };
  if (letter === 'B') return { color: '#4fc3f7', cls: 'badge-good' };
  if (letter === 'C') return { color: 'var(--warning)', cls: 'badge-good' };
  return { color: 'var(--danger)', cls: 'badge-poor' };
}

// ── Circular gauge ─────────────────────────────────────────────────────────
function ScoreGauge({ score, grade }) {
  const r = 32;
  const circumference = 2 * Math.PI * r;
  const offset = circumference * (1 - score / 100);
  const { color, cls } = gradeStyle(grade);
  const badgeLabel = grade ? (grade.split('—')[1]?.trim() ?? grade) : '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
      <div className="score-gauge" style={{ position: 'relative', width: 80, height: 80 }}>
        <svg width="80" height="80" viewBox="0 0 80 80">
          <circle cx="40" cy="40" r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="6" />
          <circle
            cx="40" cy="40" r={r}
            fill="none" stroke={color} strokeWidth="6"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="round"
            style={{ 
              filter: `drop-shadow(0 0 6px ${color})`, 
              transition: 'stroke-dashoffset 0.8s ease',
              transform: 'rotate(-90deg)',
              transformOrigin: '50% 50%'
            }}
          />
        </svg>
        <div className="score-gauge-value" style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ fontSize: '1.4em', fontWeight: 'bold', color: 'var(--text-main)', lineHeight: 1.1 }}>{score}</span>
          <span style={{ fontSize: '0.65em', color: 'var(--text-muted)' }}>/ 100</span>
        </div>
      </div>
      <span className={`score-badge ${cls}`} style={{ marginTop: '-4px' }}>{badgeLabel}</span>
    </div>
  );
}

// ── Isochrone detail chip ──────────────────────────────────────────────────
function IsochroneDetail({ raw }) {
  if (!raw) return null;
  return (
    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 4, fontSize: 10 }}>
      <span className="result-tag" title="Walkable road length within 600 m">
        🛤️ {Math.round(raw.walkable_road_length_m ?? 0)} m routes
      </span>
      <span className="result-tag" title="% of 500m area not covered by existing school buffers">
        📐 {raw.buffer_gap_pct ?? 0}% non couvert
      </span>
      <span className="result-tag" title="Whether this site falls outside existing walk isochrones">
        {raw.outside_isochrones ? '⬛ Hors isochrone' : '✅ Dans isochrone'}
      </span>
    </div>
  );
}

// ── AHP criterion row ──────────────────────────────────────────────────────
function AHPCriterionItem({ criterion, score, extraContent }) {
  const scoreValue = parseFloat(score) || 0;
  const weightPercent = (criterion.weight * 100).toFixed(0);
  const weightedScore = (scoreValue * criterion.weight).toFixed(1);

  return (
    <div className="ahp-criterion-item" title={criterion.description} style={{ padding: '8px 10px', marginBottom: '6px' }}>
      <div className="ahp-criterion-header" style={{ marginBottom: '4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span className="ahp-criterion-icon">{criterion.icon}</span>
          <span className="ahp-criterion-label" style={{ fontSize: '11px' }}>{criterion.label}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '3px' }}>
          <span className="ahp-score-value" style={{ fontSize: '12px', fontWeight: 'bold', color: 'var(--text-primary)' }}>
            {weightedScore}
          </span>
          <span style={{ fontSize: '9px', color: 'var(--text-muted)' }}>
            / {weightPercent} pts
          </span>
        </div>
      </div>
      <div className="ahp-score-bar" style={{ height: '4px', background: 'var(--border)', borderRadius: '2px', overflow: 'hidden' }}>
        <div className="ahp-score-fill" style={{ width: `${scoreValue}%`, height: '100%', background: 'var(--primary)', transition: 'width 0.8s ease' }} />
      </div>
      {extraContent}
    </div>
  );
}

// ── Main ScoreCard ─────────────────────────────────────────────────────────
export default function ScoreCard({ data, title = 'PS-SIG — School Placement Analysis' }) {
  if (!data) return null;
  const { score } = data;
  const sub = score.sub_scores;

  // Radar ordered by weight (descending)
  const radarData = useMemo(() => {
    const pts = [];
    if (sub?.demographic_analysis) {
      pts.push({ subject: 'School-Age', A: sub.demographic_analysis.target_demographics.score || 0, fullMark: 100 });
      pts.push({ subject: 'Pop Density', A: sub.demographic_analysis.population_density.score || 0, fullMark: 100 });
    }
    if (sub?.infrastructure_capacity)
      pts.push({ subject: 'Saturation', A: sub.infrastructure_capacity.surcharge_saturation.score || 0, fullMark: 100 });
    if (sub?.spatial_accessibility) {
      pts.push({ subject: 'Isochrone', A: sub.spatial_accessibility.isochrone_accessibility.score || 0, fullMark: 100 });
      pts.push({ subject: 'Routes', A: sub.spatial_accessibility.road_connectivity.score || 0, fullMark: 100 });
    }
    return pts;
  }, [sub]);

  const isoRaw = sub?.spatial_accessibility?.isochrone_accessibility?.raw_value;

  return (
    <div className="score-card" style={{ display: 'flex', flexDirection: 'column', maxHeight: 'calc(100vh - 160px)' }}>
      <div style={{ flexShrink: 0 }}>
        {/* Header */}
        <div className="score-card-header">
          <ScoreGauge score={score.final_score} grade={score.grade} />
          <div className="score-info">
            <div className="score-title">{title}</div>
            {data.coordinates && (
              <div className="score-address">
                {parseFloat(data.coordinates.lat).toFixed(5)}°N,&nbsp;
                {parseFloat(data.coordinates.lon).toFixed(5)}°E
              </div>
            )}
            {data.zone && (
              <div style={{ marginTop: 4, fontSize: 11, color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: 4 }}>
                <span>📍</span>{data.zone}
              </div>
            )}
          </div>
        </div>

        {/* Radar */}
        <div style={{ height: 160, padding: '4px 4px 0' }}>
          <ResponsiveContainer width="100%" height="100%">
            <RadarChart data={radarData} outerRadius={55}>
              <PolarGrid stroke="rgba(255,255,255,0.06)" />
              <PolarAngleAxis dataKey="subject" tick={{ fill: 'var(--text-muted)', fontSize: 9 }} />
              <Radar name="Score" dataKey="A"
                stroke="var(--primary)" fill="var(--primary)" fillOpacity={0.2} strokeWidth={1.5}
              />
            </RadarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', paddingRight: '4px', paddingBottom: '8px' }}>
        {/* AHP breakdown */}
        <div className="breakdown-grid">

        {/* Demographic Analysis — 40% combined */}
        <div className="breakdown-category">
          <div className="category-header">
            Analyse Démographique
            <span style={{ float: 'right', opacity: 0.6 }}>40%</span>
          </div>
          {sub?.demographic_analysis && (
            <>
              <AHPCriterionItem
                criterion={AHP_CRITERIA.target_demographics}
                score={sub.demographic_analysis.target_demographics.score}
              />
              <AHPCriterionItem
                criterion={AHP_CRITERIA.population_density}
                score={sub.demographic_analysis.population_density.score}
              />
            </>
          )}
        </div>

        {/* Spatial Accessibility — 35% combined */}
        <div className="breakdown-category">
          <div className="category-header">
            Accessibilité Spatiale
            <span style={{ float: 'right', opacity: 0.6 }}>35%</span>
          </div>
          {sub?.spatial_accessibility && (
            <>
              <AHPCriterionItem
                criterion={AHP_CRITERIA.isochrone_accessibility}
                score={sub.spatial_accessibility.isochrone_accessibility.score}
                extraContent={<IsochroneDetail raw={isoRaw} />}
              />
              <AHPCriterionItem
                criterion={AHP_CRITERIA.road_connectivity}
                score={sub.spatial_accessibility.road_connectivity.score}
              />
            </>
          )}

        </div>

        {/* Infrastructure — 25% */}
        <div className="breakdown-category">
          <div className="category-header">
            Infrastructure &amp; Capacité
            <span style={{ float: 'right', opacity: 0.6 }}>25%</span>
          </div>
          {sub?.infrastructure_capacity && (
            <AHPCriterionItem
              criterion={AHP_CRITERIA.surcharge_saturation}
              score={sub.infrastructure_capacity.surcharge_saturation.score}
            />
          )}
        </div>
      </div>

      {/* School metadata */}
      {data.school && (
        <div style={{ padding: '0 12px 12px', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {data.school.capacite_max > 0 && <div className="result-tag">🏛️ Cap. {data.school.capacite_max}</div>}
          <div className="result-tag">{data.school.is_active ? '🔴 Actif' : '🟢 Disponible'}</div>
          {data.school.classification && <div className="result-tag">📋 {data.school.classification}</div>}
        </div>
      )}
      </div>
    </div>
  );
}