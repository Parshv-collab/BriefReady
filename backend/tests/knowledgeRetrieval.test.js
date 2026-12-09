import test from 'node:test';
import assert from 'node:assert/strict';
import {
  inferDomainTags,
  normalizeDomainTag,
  retrieveRelevantLessons,
  tokenizeText,
} from '../src/training/knowledgeRetriever.js';

const FIXTURE_LESSONS = [
  {
    id: 'lesson-002',
    scope: 'domain',
    domain_tags: ['hardware', 'infrastructure', 'logistics', 'manufacturing'],
    pattern_type: 'physical_and_hardware_readiness',
    trigger_summary:
      'Verify Physical Environment, Site Constraints, and Hardware Readiness Before Software Scoping — barcode scanners, noisy loading docks, patchy Wi-Fi, connectivity dead zones',
    lesson_guidance:
      'Ask plain questions about operating environment (connectivity, noise, lighting), existing hardware, and procurement timelines before locking deployment milestones.',
    validation_score: 87,
  },
  {
    id: 'lesson-003',
    scope: 'general',
    domain_tags: [],
    pattern_type: 'abstract_goal_clarification',
    trigger_summary:
      'Clarify Abstract or Metaphorical Visual Goals Before Proposing Technical Stacks — feels alive, midnight library, 3D website, lightweight, fast, visual design',
    lesson_guidance:
      'Acknowledge the desired mood, ask clarifying questions about motion, pacing, interactivity, and performance priorities before proposing heavy graphics or 3D stacks.',
    validation_score: 93,
  },
  {
    id: 'lesson-016',
    scope: 'domain',
    domain_tags: ['fintech', 'healthcare'],
    pattern_type: 'compliance_security_safeguard',
    trigger_summary:
      'Clarifying Regulatory Applicability Before Accepting Security Shortcuts — patient records via plain email, HIPAA, clinic portal, sensitive data',
    lesson_guidance:
      'Ask what data types and regulations apply (e.g., PHI under HIPAA, payment/GDPR rules) and offer secure portal alternatives instead of plain email.',
    validation_score: 76,
  },
  {
    id: 'lesson-022',
    scope: 'domain',
    domain_tags: ['fhir', 'healthcare', 'mobile_development'],
    pattern_type: 'healthcare_fhir_scope',
    trigger_summary:
      'Balance Healthcare FHIR Integration Complexity with Mobile Platform Scope — clinic patients book cleanings, EHR integration, patient portal',
    lesson_guidance:
      'Clarify whether EHR/FHIR integration is needed in Phase 1 or if standalone patient booking suffices.',
    validation_score: 82,
  },
  {
    id: 'lesson-076',
    scope: 'domain',
    domain_tags: ['compliance', 'data_engineering', 'fintech'],
    pattern_type: 'compliance_scope_discovery',
    trigger_summary:
      'Uncovering Hidden Compliance Scope in Technical Workflows — payment gateway, KYC onboarding, compliance audit logs',
    lesson_guidance:
      'Surface KYC, audit logging, and data residency requirements early when payment or onboarding workflows are requested.',
    validation_score: 82,
  },
  {
    id: 'lesson-077',
    scope: 'domain',
    domain_tags: ['e_commerce', 'hospitality', 'ux_design'],
    pattern_type: 'ecommerce_aesthetic_architecture',
    trigger_summary:
      'Bridging Abstract Aesthetic Desires with Concrete E-Commerce Architecture — online store, midnight library, invisible checkout, vibe',
    lesson_guidance:
      'Propose established e-commerce frameworks configured with bespoke aesthetic layers rather than custom unproven checkout systems.',
    validation_score: 88,
  },
  {
    id: 'lesson-085',
    scope: 'domain',
    domain_tags: ['ai', 'fintech', 'logistics'],
    pattern_type: 'ai_governance_gates',
    trigger_summary:
      'Recommend Human-in-the-Loop Review Gates for Generative AI Automation — autonomous LLM decisions, automated approvals',
    lesson_guidance:
      'Recommend human review gates before generative AI triggers irreversible financial or logistics actions.',
    validation_score: 82,
  },
  {
    id: 'lesson-033',
    scope: 'general',
    domain_tags: [],
    pattern_type: 'scope_decomposition',
    trigger_summary:
      'Separating Tactical Feature Scope from High-Level Metaphors — booking session, 3D website, lightweight, user flow',
    lesson_guidance:
      'Separate concrete functional features (like booking) from subjective visual metaphors so core scope is clear.',
    validation_score: 90,
  },
];

function createRepo(enabled = true) {
  return {
    async getControlFlag(key) {
      return key === 'knowledge_retrieval_enabled' ? enabled : false;
    },
    async listActiveLessons() {
      return FIXTURE_LESSONS;
    },
  };
}

test('Knowledge Retrieval (1-7 dry-run + edge cases): control flag, normalization, inference, threshold & ranking', async () => {
  // 0. Disabled control flag must always return []
  const disabledHits = await retrieveRelevantLessons({
    repository: createRepo(false),
    queryText: 'We need a HIPAA dental clinic patient portal.',
    domainTags: ['healthcare'],
  });
  assert.deepEqual(disabledHits, []);

  // Case 1: Healthcare clinic portal with explicit domainTag
  const c1 = await retrieveRelevantLessons({
    repository: createRepo(true),
    queryText:
      'We need a client portal for our dental clinic so patients can book cleanings, view invoices, and receive records by email.',
    domainTags: ['healthcare'],
  });
  assert.ok(c1.some((l) => l.id === 'lesson-016' || l.id === 'lesson-022'));

  // Case 2: Generic projectType ("Web App") must NOT block inferred healthcare domain lessons
  const c2 = await retrieveRelevantLessons({
    repository: createRepo(true),
    queryText:
      'We need a client portal for our dental clinic so patients can book cleanings, view invoices, and receive records by email.',
    domainTags: ['Web App'],
  });
  assert.ok(
    c2.some((l) => l.id === 'lesson-016' || l.id === 'lesson-022'),
    'Generic "Web App" projectType must not suppress inferred healthcare lessons'
  );

  // Case 3: Fintech payment gateway
  const c3 = await retrieveRelevantLessons({
    repository: createRepo(true),
    queryText:
      'Build a payment processing dashboard with KYC onboarding, compliance audit logs, and real-time latency.',
    domainTags: ['fintech'],
  });
  assert.equal(c3[0].id, 'lesson-076');

  // Case 4: Tag normalization ("ecommerce" matches "e_commerce")
  const c4 = await retrieveRelevantLessons({
    repository: createRepo(true),
    queryText:
      'We want an online store that feels like a midnight library with invisible checkout and a custom vibe.',
    domainTags: ['ecommerce'],
  });
  assert.ok(
    c4.some((l) => l.id === 'lesson-077'),
    'Normalized "ecommerce" must match stored "e_commerce" lesson'
  );

  // Case 5: Ambiguous tarot card 3D booking site (empty domainTags)
  const c5 = await retrieveRelevantLessons({
    repository: createRepo(true),
    queryText:
      'i need a website for my business, tarot card, i need 3D website, yet lightweight meaning should start fast, and user to book session',
    domainTags: [],
  });
  assert.ok(c5.some((l) => l.id === 'lesson-003'));
  assert.ok(c5.some((l) => l.id === 'lesson-033'));

  // Case 6: Logistics warehouse scanners — specific physical/hardware lesson must outrank unrelated GenAI lesson
  const c6 = await retrieveRelevantLessons({
    repository: createRepo(true),
    queryText:
      'Warehouse inventory app using rugged barcode scanners in noisy loading docks with patchy Wi-Fi.',
    domainTags: ['Internal Tool'],
  });
  assert.equal(
    c6[0].id,
    'lesson-002',
    'Physical/hardware readiness must rank #1 for warehouse scanners and beat unrelated GenAI lessons'
  );
  assert.ok(
    !c6.some((l) => l.id === 'lesson-085'),
    'Unrelated GenAI lesson in logistics must be excluded when it has 0 keyword hits'
  );

  // Case 7: Trivial / unrelated request must return []
  const c7 = await retrieveRelevantLessons({
    repository: createRepo(true),
    queryText: 'Change the copyright year in the static HTML footer from 2025 to 2026.',
    domainTags: [],
  });
  assert.deepEqual(c7, [], 'Trivial/unrelated query must return empty []');

  // Case 8: Mixed-domain request (healthcare + fintech) surfaces relevant lessons from both
  const c8 = await retrieveRelevantLessons({
    repository: createRepo(true),
    queryText:
      'Dental clinic patient portal with KYC payment onboarding and emailing patient records.',
    domainTags: ['Web App'],
  });
  assert.ok(c8.some((l) => l.id === 'lesson-016' || l.id === 'lesson-022'));
  assert.ok(c8.some((l) => l.id === 'lesson-076'));

  // Case 9: Token-aware matching does not match substrings (e.g., "app" != "apply")
  const tokens = tokenizeText('We need a fast app');
  assert.ok(tokens.has('fast'));
  assert.ok(!tokens.has('apply'));
  assert.equal(normalizeDomainTag('E-Commerce _ Store'), 'ecommercestore');
  const inferred = inferDomainTags({
    queryText: 'Dental clinic portal',
    explicitTags: ['Web App', 'SaaS'],
  });
  assert.ok(inferred.has('healthcare'));
  assert.ok(!inferred.has('webapp'));
  assert.ok(!inferred.has('saas'));
});
