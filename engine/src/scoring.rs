//! Transparent opportunity scoring — a line-for-line Rust port of
//! `scoreTrend()` in `src/lib/engine.ts`. Same formulas, same rounding,
//! same saturation penalty, so scores are identical to the TS engine.

use crate::types::{ScoreBreakdown, Trend, TrendCategory, Weights};
use crate::util::clamp100;

pub fn score_trend(trend: &Trend, weights: &Weights, brand_keywords: &[&str]) -> ScoreBreakdown {
    let timeliness = match trend.category {
        TrendCategory::Breaking => 95,
        TrendCategory::Accelerating => 88,
        TrendCategory::Emerging => 80,
        TrendCategory::Mainstream => 62,
        TrendCategory::Evergreen => 55,
        TrendCategory::Declining => 30,
    };

    let brand_alignment = if !brand_keywords.is_empty() {
        let hits = trend
            .keywords
            .iter()
            .filter(|k| {
                brand_keywords
                    .iter()
                    .any(|b| k.to_lowercase().contains(&b.to_lowercase()))
            })
            .count() as i64;
        clamp100(50.0 + hits as f64 * 14.0 + trend.audience_relevance as f64 * 0.3)
    } else {
        clamp100(45.0 + trend.audience_relevance as f64 * 0.45)
    };

    let originality = clamp100(105.0 - trend.competition as f64 * 0.9);
    let discussion = clamp100(
        trend.velocity as f64 * 0.55 + trend.audience_relevance as f64 * 0.45,
    );
    let trend_relevance = clamp100(
        trend.velocity as f64 * 0.7 + (100 - trend.maturity) as f64 * 0.3,
    );

    let parts: [(i64, i64); 7] = [
        (trend_relevance, weights.trend_relevance),
        (trend.audience_relevance, weights.audience_relevance),
        (originality, weights.originality),
        (timeliness, weights.timeliness),
        (discussion, weights.discussion_potential),
        (brand_alignment, weights.brand_alignment),
        (trend.evidence_quality, weights.evidence_quality),
    ];
    let sum_w: i64 = parts.iter().map(|(_, w)| *w).sum();
    let sum_w = if sum_w == 0 { 1 } else { sum_w } as f64;

    let weighted: f64 = parts.iter().map(|(p, w)| *p as f64 * *w as f64 / sum_w).sum();
    let penalty = ((trend.competition - 60).max(0) as f64) * 0.12;
    let total = clamp100(weighted - penalty);

    ScoreBreakdown {
        trend_relevance,
        audience_relevance: trend.audience_relevance,
        originality,
        competitive_saturation: clamp100((100 - originality) as f64),
        timeliness,
        discussion_potential: discussion,
        brand_alignment,
        evidence_quality: trend.evidence_quality,
        total,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::demo::demo_trends;

    #[test]
    fn scores_are_bounded_with_full_breakdown() {
        let w = Weights::default();
        for t in demo_trends() {
            let s = score_trend(&t, &w, &[]);
            for v in [
                s.trend_relevance,
                s.audience_relevance,
                s.originality,
                s.timeliness,
                s.discussion_potential,
                s.brand_alignment,
                s.evidence_quality,
                s.competitive_saturation,
                s.total,
            ] {
                assert!((0..=100).contains(&v), "{v} out of bounds for {}", t.id);
            }
        }
    }

    #[test]
    fn high_competition_lowers_originality() {
        let w = Weights::default();
        let mut hot = demo_trends()[0].clone();
        let mut cool = hot.clone();
        hot.competition = 95;
        cool.competition = 10;
        assert!(score_trend(&hot, &w, &[]).originality < score_trend(&cool, &w, &[]).originality);
    }

    #[test]
    fn timeliness_by_category() {
        let w = Weights::default();
        let mut t = demo_trends()[0].clone();
        t.category = TrendCategory::Breaking;
        assert_eq!(score_trend(&t, &w, &[]).timeliness, 95);
        t.category = TrendCategory::Declining;
        assert_eq!(score_trend(&t, &w, &[]).timeliness, 30);
    }

    #[test]
    fn zero_weights_do_not_divide_by_zero() {
        let w = Weights {
            trend_relevance: 0,
            audience_relevance: 0,
            originality: 0,
            timeliness: 0,
            discussion_potential: 0,
            brand_alignment: 0,
            evidence_quality: 0,
        };
        let s = score_trend(&demo_trends()[0], &w, &[]);
        assert!(s.total >= 0);
    }
}
