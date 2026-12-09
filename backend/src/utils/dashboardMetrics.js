import { REJECTION_REASONS } from '../schemas/briefSchemas.js';

function getLinkState(session, nowMs) {
  if (!session) return 'none';
  if (session.status === 'closed') return 'revoked';
  if (session.status === 'completed' || session.status === 'needs_freelancer_review') {
    return 'completed';
  }
  if (new Date(session.expiresAt).getTime() <= nowMs) return 'expired';
  return 'active';
}

function getPipelineStatus(brief, latestSession, linkState) {
  if (brief.outcomeStatus === 'converted') return 'converted';
  if (brief.outcomeStatus === 'rejected') return 'rejected';
  if (
    latestSession?.status === 'needs_freelancer_review' ||
    linkState === 'expired'
  ) {
    return 'needs_attention';
  }
  if (latestSession?.status === 'completed') return 'brief_ready';
  if (latestSession?.status === 'in_progress') return 'interview_in_progress';
  if (latestSession?.status === 'pending' && linkState === 'active') {
    return 'awaiting_client';
  }
  return 'new_project';
}

/**
 * Computes real, non-fabricated dashboard metrics, funnel counts, rejection insights,
 * and project pipeline rows from stored briefs and interview sessions.
 */
export function computeDashboardMetrics(briefs, sessions, now = new Date()) {
  const nowMs = now.getTime();
  const sessionsByBrief = new Map();

  for (const s of sessions) {
    if (!sessionsByBrief.has(s.briefId)) {
      sessionsByBrief.set(s.briefId, []);
    }
    sessionsByBrief.get(s.briefId).push(s);
  }

  let linksUsed = 0;
  let linksOpened = 0;
  let linksRevokedOrExpired = 0;

  for (const s of sessions) {
    const used = (s.turns?.length ?? 0) > 0 || Boolean(s.startedAt);
    const opened = Boolean(s.firstOpenedAt) || used;
    if (used) linksUsed += 1;
    if (opened) linksOpened += 1;
    if (s.status === 'closed' || new Date(s.expiresAt).getTime() <= nowMs) {
      linksRevokedOrExpired += 1;
    }
  }

  let convertedClients = 0;
  let rejectedProjects = 0;
  const rejectionCounts = Object.fromEntries(REJECTION_REASONS.map((r) => [r, 0]));

  let funnelLinkGenerated = 0;
  let funnelClientOpened = 0;
  let funnelClientCompleted = 0;
  let funnelFreelancerReviewed = 0;

  const projects = briefs.map((brief) => {
    const briefSessions = sessionsByBrief.get(brief.id) ?? [];
    // Sessions are ordered newest first from repository
    const latestSession = briefSessions[0] ?? null;
    const linkState = getLinkState(latestSession, nowMs);
    const pipelineStatus = getPipelineStatus(brief, latestSession, linkState);

    if (brief.outcomeStatus === 'converted') convertedClients += 1;
    if (brief.outcomeStatus === 'rejected') {
      rejectedProjects += 1;
      if (brief.rejectionReason && rejectionCounts[brief.rejectionReason] !== undefined) {
        rejectionCounts[brief.rejectionReason] += 1;
      }
    }

    if (briefSessions.length > 0) funnelLinkGenerated += 1;
    if (
      briefSessions.some(
        (s) => Boolean(s.firstOpenedAt) || (s.turns?.length ?? 0) > 0 || Boolean(s.startedAt)
      )
    ) {
      funnelClientOpened += 1;
    }
    if (
      briefSessions.some(
        (s) => s.status === 'completed' || s.status === 'needs_freelancer_review'
      )
    ) {
      funnelClientCompleted += 1;
    }
    if (brief.briefReviewedAt) {
      funnelFreelancerReviewed += 1;
    }

    const timestamps = [brief.updatedAt, latestSession?.updatedAt].filter(Boolean);
    const lastActivityAt =
      timestamps.sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] ||
      brief.createdAt;

    return {
      id: brief.id,
      clientLabel: brief.clientLabel ?? null,
      title: brief.editableBrief?.title ?? 'Untitled Brief',
      pipelineStatus,
      interviewStatus: latestSession?.status ?? null,
      linkState,
      turnsCount: latestSession?.turns?.length ?? 0,
      outcomeStatus: brief.outcomeStatus ?? null,
      rejectionReason: brief.rejectionReason ?? null,
      rejectionNote: brief.rejectionNote ?? null,
      briefReviewedAt: brief.briefReviewedAt ?? null,
      createdAt: brief.createdAt,
      lastActivityAt,
    };
  });

  const decidedProjects = convertedClients + rejectedProjects;
  const conversionRate =
    decidedProjects > 0
      ? Math.round((convertedClients / decidedProjects) * 1000) / 10
      : null;

  const rejectionBreakdown = REJECTION_REASONS.map((reason) => ({
    reason,
    count: rejectionCounts[reason],
  })).filter((entry) => entry.count > 0);

  return {
    overview: {
      totalProjects: briefs.length,
      interviewLinksCreated: sessions.length,
      linksUsed,
      linksOpened,
      linksRevokedOrExpired,
      convertedClients,
      rejectedProjects,
      decidedProjects,
      conversionRate,
    },
    funnel: {
      linkGenerated: funnelLinkGenerated,
      clientOpened: funnelClientOpened,
      clientCompleted: funnelClientCompleted,
      freelancerReviewed: funnelFreelancerReviewed,
      converted: convertedClients,
    },
    rejectionBreakdown,
    projects,
  };
}
