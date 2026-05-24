import React, { useMemo } from 'react';
import { RadarChart, Radar, PolarGrid, PolarAngleAxis, ResponsiveContainer } from 'recharts';

const AHP_CRITERIA = {
  population_density: { 
    label: 'Population Density', 
    icon: '👥', 
    weight: 0.05,
    category: 'demographic_analysis'
  },
  target_demographics: { 
    label: 'School-Age Population', 
    icon: '🎒', 
    weight: 0.30,
    category: 'demographic_analysis'
  },
  surcharge_saturation: { 
    label: 'School Saturation', 
    icon: '🏫', 
    weight: 0.25,
    category: 'infrastructure_capacity'
  },
  isochrone_accessibility: { 
    label: '10-min Walking', 
    icon: '🚶', 
    weight: 0.25,
    category: 'spatial_accessibility'
  },
  road_connectivity: { 
    label: 'Réseau Routier', 
    icon: '🛣️', 
    weight: 0.15,
    category: 'spatial_accessibility'
  }
};

function ScoreGauge({ score }) {
  const r = 28;
  const circumference = 2 * Math.PI * r;
  const offset = circumference * (1 - score / 100);

  const color = score >= 65 ? 'var(--success)' : score >= 35 ? 'var(--warning)' : 'var(--danger)';
  const badge = score >= 65 ? { cls: 'badge-excellent', label: 'Excellent' }
    : score >= 35 ? { cls: 'badge-good', label: 'Bon' }
    : { cls: 'badge-poor', label: 'Faible' };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
      <div className="score-gauge">
        <svg width="70" height="70" viewBox="0 0 70 70">
          <circle cx="35" cy="35" r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="5" />
          <circle
            cx="35" cy="35" r={r}
            fill="none"
            stroke={color}
            strokeWidth="5"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="round"
            style={{ filter: `drop-shadow(0 0 6px ${color})`, transition: 'stroke-dashoffset 0.8s ease' }}
          />
        </svg>
        <div className="score-gauge-value">
          {score}
          <span className="score-gauge-label">/ 100</span>
        </div>
      </div>
      <span className={`score-badge ${badge.cls}`}>{badge.label}</span>
    </div>
  );
}

function BreakdownItem({ icon, label, value, unit, inverse }) {
  return (
    <div className="breakdown-item">
      <span className="breakdown-icon">{icon}</span>
      <div className="breakdown-label">{label}</div>
      <div className="breakdown-value">
        {value ?? '—'}
        {unit && <span className="breakdown-unit">{unit}</span>}
      </div>
    </div>
  );
}

function AHPCriterionItem({ criterion, score }) {
  const scoreValue = parseFloat(score) || 0;
  const weightPercent = (criterion.weight * 100).toFixed(0);
  const weightedScore = (scoreValue * criterion.weight).toFixed(1);
  
  return (
    <div className="ahp-criterion-item">
      <div className="ahp-criterion-header">
        <span className="ahp-criterion-icon">{criterion.icon}</span>
        <span className="ahp-criterion-label">{criterion.label}</span>
        <span className="ahp-criterion-weight">{weightPercent}%</span>
      </div>
      <div className="ahp-criterion-scores">
        <div className="ahp-score-bar">
          <div 
            className="ahp-score-fill" 
            style={{ width: `${scoreValue}%` }}
          />
        </div>
        <div className="ahp-score-values">
          <span className="ahp-score-value" style={{ fontWeight: 'bold' }}>{weightedScore}</span>
          <span className="ahp-weighted-score" style={{ marginLeft: '4px', fontSize: '0.85em', color: 'var(--text-muted)' }}>/ {weightPercent} pts</span>
        </div>
      </div>
    </div>
  );
}

export default function ScoreCard({ data, title = 'PS-SIG - School Placement Analysis' }) {
  if (!data) return null;
  const { score } = data;
  const subScores = score.sub_scores;

  const radarData = useMemo(() => {
    const data = [];
    
    // Extract scores from the nested structure
    if (subScores?.demographic_analysis) {
      data.push({
        subject: 'Pop Density',
        A: subScores.demographic_analysis.population_density.score || 0,
        fullMark: 100
      });
      data.push({
        subject: 'School-Age',
        A: subScores.demographic_analysis.target_demographics.score || 0,
        fullMark: 100
      });
    }
    
    if (subScores?.infrastructure_capacity) {
      data.push({
        subject: 'School Saturation',
        A: subScores.infrastructure_capacity.surcharge_saturation.score || 0,
        fullMark: 100
      });
    }
    
    if (subScores?.spatial_accessibility) {
      data.push({
        subject: '10-min Walk',
        A: subScores.spatial_accessibility.isochrone_accessibility.score || 0,
        fullMark: 100
      });
      data.push({
        subject: 'Réseau Routier',
        A: subScores.spatial_accessibility.road_connectivity.score || 0,
        fullMark: 100
      });
    }
    
    return data;
  }, [subScores]);

  return (
    <div className="score-card">
      <div className="score-card-header">
        <ScoreGauge score={score.final_score} />
        <div className="score-info">
          <div className="score-title">{title}</div>
          {data.local && (
            <div className="score-address">{data.local.address || 'Coordonnée personnalisée'}</div>
          )}
          {data.coordinates && (
            <div className="score-address">
              {parseFloat(data.coordinates.lat).toFixed(5)}°N, {parseFloat(data.coordinates.lon).toFixed(5)}°E
            </div>
          )}
          {data.zone && (
            <div style={{ marginTop: 4, fontSize: 11, color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <span>📍</span> {data.zone}
            </div>
          )}
        </div>
      </div>

      {/* Radar Chart */}
      <div style={{ height: 160, padding: '8px 4px 0' }}>
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart data={radarData} outerRadius={55}>
            <PolarGrid stroke="rgba(255,255,255,0.06)" />
            <PolarAngleAxis dataKey="subject" tick={{ fill: 'var(--text-muted)', fontSize: 9 }} />
            <Radar
              name="Score"
              dataKey="A"
              stroke="var(--primary)"
              fill="var(--primary)"
              fillOpacity={0.2}
              strokeWidth={1.5}
            />
          </RadarChart>
        </ResponsiveContainer>
      </div>

      {/* AHP Criteria Breakdown */}
      <div className="breakdown-grid">
        {/* Demographic Analysis (35%) */}
        <div className="breakdown-category">
          <div className="category-header">Demographic Analysis (35%)</div>
          {subScores?.demographic_analysis && (
            <>
              <AHPCriterionItem 
                criterion={AHP_CRITERIA.population_density}
                score={subScores.demographic_analysis.population_density.score}
              />
              <AHPCriterionItem 
                criterion={AHP_CRITERIA.target_demographics}
                score={subScores.demographic_analysis.target_demographics.score}
              />
            </>
          )}
        </div>

        {/* Infrastructure & Capacity (25%) */}
        <div className="breakdown-category">
          <div className="category-header">Infrastructure & Capacity (25%)</div>
          {subScores?.infrastructure_capacity && (
            <AHPCriterionItem 
              criterion={AHP_CRITERIA.surcharge_saturation}
              score={subScores.infrastructure_capacity.surcharge_saturation.score}
            />
          )}
        </div>

        {/* Spatial Accessibility & Networks (40%) */}
        <div className="breakdown-category">
          <div className="category-header">Spatial Accessibility & Networks (40%)</div>
          {subScores?.spatial_accessibility && (
            <>
              <AHPCriterionItem 
                criterion={AHP_CRITERIA.isochrone_accessibility}
                score={subScores.spatial_accessibility.isochrone_accessibility.score}
              />
              <AHPCriterionItem 
                criterion={AHP_CRITERIA.road_connectivity}
                score={subScores.spatial_accessibility.road_connectivity.score}
              />
            </>
          )}
        </div>
      </div>

      {data.local && (
        <div style={{ padding: '0 12px 12px', display: 'flex', gap: 8 }}>
          <div className="result-tag">📐 {data.local.surface_m2 ?? '—'} m²</div>
          <div className="result-tag">{data.local.is_active ? '🔴 Actif' : '🟢 Disponible'}</div>
        </div>
      )}
    </div>
  );
}
