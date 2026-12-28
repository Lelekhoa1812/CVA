# Graph Report - cv-assistant  (2026-12-29)

## Corpus Check
- 552 files · ~456,858 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 4433 nodes · 12513 edges · 171 communities (146 shown, 15 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 75 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `5aefa32e`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- sources.ts
- sanitise.ts
- profile/route.ts
- schema.ts
- career/ats.ts
- cover-letter-advanced.ts
- pdf-renderer.ts
- ai.ts
- ai-coaching.ts
- documents/grounding.ts
- ApplyStep.tsx
- jobs/fit.ts
- connectToDatabase
- cover-letter/pdf/route.ts
- resume-choice.ts
- render.ts
- search/page.tsx
- answer
- content-tests.ts
- generate/page.tsx
- bind.ts
- generate/cover-letter/route.ts
- reportFailure
- market-analyst.ts
- documents/types.ts
- documents/agent.ts
- session/[id]/route.ts
- inbox.ts
- buildApiUrl
- package.json
- service.ts
- ats-clients.ts
- search/types.ts
- json.ts
- profile/page.tsx
- normalizeInline
- compilerOptions
- context.ts
- alerts.ts
- discovery.ts
- jobs/[id]/page.tsx
- dependencies
- lib/client.ts
- UserContext.ts
- next
- devDependencies
- http/route.ts
- engine.ts
- messageOf
- photo/route.ts
- career/types.ts
- cn
- src/middleware.ts
- reader/route.ts
- scripts
- outcomes.ts
- security/harness.ts
- tracker.ts
- agent-run.ts
- eslint.config.mjs
- cover-letter-service.ts
- generateJsonSafe
- search/run-tests.ts
- vercel.json
- profile-import.ts
- decisions.ts
- auto-apply/browser.ts
- ProfilePage
- postcss.config.mjs
- withSession
- 0004. Gate two-column reading order page by page
- layout.ts
- experience-ordering.ts
- profile-merge.ts
- fallback.ts
- run.ts
- Auto Apply: strict quality metrics
- 0001. 28 December owner scope for the audit mission
- auto-apply/run-tests.ts
- extras-tests.ts
- jev/client.ts
- User.ts
- auto-apply/agent.ts
- cover-letter.ts
- profile-decisions.ts
- Configuration reference
- CV Assistant data models
- 3. Routes
- ClarificationQuestions.tsx
- AI layer
- apiErrorText
- inspect
- ranking.ts
- jd.ts
- flow-order-probe.ts
- enhance/route.ts
- Architecture
- ats-report.ts
- public-url.ts
- enhance-targeted/route.ts
- playwright-core
- agent-e2e.ts
- Auto Apply engine
- redact.ts
- figures.ts
- SearchSource
- career/run-tests.ts
- [jobId]/cover-letter/route.ts
- JobLead.ts
- 0005. Omit an unchecked letter sentence with no clear sole-source match
- agency.ts
- useResumeStudio.ts
- profile-tests.ts
- runApplyAgent
- Contributing guide
- Documents
- resume-render-tests.ts
- playwright
- Cover letters and employer answers
- Job search
- Deployment and operations
- Auto Apply
- Profile
- Testing and quality guide
- agent-fill.ts
- stream/route.ts
- Verification run log
- fillField
- Resume Lab
- grounding-lexical-experiment.ts
- jobs/route.ts
- lib/auto-apply/types.ts
- embed-noto-sans-fonts.ts
- copy/route.ts
- Application agent
- My jobs
- new/route.ts
- Synthetic cover-letter “no claim” diagnostic
- overrides
- next.config.ts
- domutils/package.json
- Mission log
- provider.js
- grounding-heldout.md
- source-replacement-held-prototype.md
- held-tabs.ts
- Fit check pipeline
- Past-tense and “I have” trigger challenge
- Local synthetic challenge: personal-claim trigger
- profile.ts
- DESIGN.md
- attribution-challenge.md
- Experimental PDF flow-order oracle
- grounding-proof-probe.md
- reading-order-geometry.md
- vietnamese-pdf.md
- PRODUCT.md
- security/run-tests.ts
- pdfToImages
- layoutTitle
- reader.ts

## God Nodes (most connected - your core abstractions)
1. `connectToDatabase()` - 103 edges
2. `withSession()` - 96 edges
3. `cn()` - 76 edges
4. `react` - 72 edges
5. `messageOf()` - 66 edges
6. `modelRateLimit()` - 63 edges
7. `mongoose` - 59 edges
8. `buildApiUrl()` - 58 edges
9. `buildSnapshot()` - 56 edges
10. `readJsonBody()` - 52 edges

## Surprising Connections (you probably didn't know these)
- `drawLabelValue()` --indirect_call--> `page()`  [INFERRED]
  src/app/api/generate/cover-letter/pdf/route.ts → evals/flow-order-probe.ts
- `drawPageFurniture()` --indirect_call--> `page()`  [INFERRED]
  src/app/api/generate/cover-letter/pdf/route.ts → evals/flow-order-probe.ts
- `bullets()` --indirect_call--> `page()`  [INFERRED]
  src/lib/resume/pdf-renderer.ts → evals/flow-order-probe.ts
- `paragraph()` --indirect_call--> `page()`  [INFERRED]
  src/lib/resume/pdf-renderer.ts → evals/flow-order-probe.ts
- `section()` --indirect_call--> `page()`  [INFERRED]
  src/lib/resume/pdf-renderer.ts → evals/flow-order-probe.ts

## Import Cycles
- None detected.

## Communities (171 total, 15 thin omitted)

### Community 0 - "sources.ts"
Cohesion: 0.10
Nodes (51): buildLinkedInSearchUrl(), buildResult(), crawlLandingPage(), crawlLinkedIn(), extractJsonLdPayload(), extractSeekContextDetails(), fetchHtml(), fetchHtmlWithBlockedRetry() (+43 more)

### Community 1 - "sanitise.ts"
Cohesion: 0.11
Nodes (22): cheerio, css-tree, BINDS, CssResult, declaration(), DISPLAY, Dropped, EACH (+14 more)

### Community 2 - "profile/route.ts"
Cohesion: 0.13
Nodes (40): cleanString(), coerceSerializableProfile(), createStableHash(), createSummarizer(), ensureCreatedAt(), findExistingExperience(), GET(), getExperienceContentHash() (+32 more)

### Community 3 - "schema.ts"
Cohesion: 0.15
Nodes (20): dynamic, maxDuration, runtime, sequentialSchema, advancedSearchAnswerSchema, advancedSearchQuestionPlanSchema, advancedSearchQuestionSchema, advancedSearchSessionSchema (+12 more)

### Community 4 - "career/ats.ts"
Cohesion: 0.27
Nodes (10): AMBIGUOUS, escapeRegExp(), refineAtsReportWithJev(), keywordInText(), REQUIRED_SECTIONS, skillInText(), validateResumeDraft(), AtsValidationReport (+2 more)

### Community 5 - "cover-letter-advanced.ts"
Cohesion: 0.11
Nodes (39): AdvancedCoverLetterResult, AdvancedGenerationTrace, AdvancedRequirement, buildAdvancedCoverLetterPrompt(), buildAdvancedEmployerAnswerPrompt(), buildAdvancedEvidenceContext(), buildCoveragePlannerPrompt(), buildFinalItems() (+31 more)

### Community 6 - "pdf-renderer.ts"
Cohesion: 0.07
Nodes (47): profile, accentColor(), Align, applyJevTriage(), CandidateItem, collectBackfillItems(), collectItems(), compactSentences() (+39 more)

### Community 7 - "ai.ts"
Cohesion: 0.08
Nodes (43): aiDeadline, budgetLeft(), ContentRole, createResponse(), DEFAULT_MODELS, firstTokenSeconds(), GenerateContentPayload, GenerateContentResult (+35 more)

### Community 8 - "ai-coaching.ts"
Cohesion: 0.09
Nodes (30): AICoachingResult, AICoachingUnavailableError, AICoachingValidationError, analyzeJobDescription(), AtsReview, atsReviewSchema, clampScore(), collectResumeItems() (+22 more)

### Community 9 - "documents/grounding.ts"
Cohesion: 0.04
Nodes (116): approvals(), object(), same(), STOP, uncertainApproval(), bodyWords(), factParagraphs(), stem() (+108 more)

### Community 10 - "ApplyStep.tsx"
Cohesion: 0.05
Nodes (67): ActivityRail(), EVENT_TONE, ApiError, autoApplyApi, call(), filtersFromBrief(), splitCsv(), AGENT_LABELS (+59 more)

### Community 11 - "jobs/fit.ts"
Cohesion: 0.18
Nodes (13): scoreLeadFit(), loadOutcomeTelemetry(), assessFit(), latestFit(), ApplicationEvent, ApplicationEventModel, ApplicationEventSchema, DimensionScoreSchema (+5 more)

### Community 12 - "connectToDatabase"
Cohesion: 0.06
Nodes (68): bodySchema, dynamic, maxDuration, POST(), runtime, dynamic, GET(), runtime (+60 more)

### Community 13 - "cover-letter/pdf/route.ts"
Cohesion: 0.10
Nodes (33): ACCENT, ACCENT_SOFT, BORDER, drawCharacterSpacedText(), drawRightAlignedText(), extractLetterParagraphs(), fallbackParagraphs(), INK (+25 more)

### Community 14 - "resume-choice.ts"
Cohesion: 0.48
Nodes (6): sha256(), LockedResume, lockResume(), mixesUp(), plainCopy(), SEEDS_OF_TWO()

### Community 15 - "render.ts"
Cohesion: 0.06
Nodes (70): main(), main(), cases, main(), assert, { deflateSync }, { getDocument }, { join } (+62 more)

### Community 16 - "search/page.tsx"
Cohesion: 0.11
Nodes (26): AdvancedSearchQuestionDraft, buildAdvancedSearchSession(), buildQuestionHelper(), buildQuestionId(), CompletionSummary, formatElapsed(), formatInstructionExpansionSummary(), getDuplicateGroupCount() (+18 more)

### Community 17 - "answer"
Cohesion: 0.06
Nodes (48): dynamic, Params, POST(), runtime, dynamic, maxDuration, Params, POST() (+40 more)

### Community 18 - "content-tests.ts"
Cohesion: 0.05
Nodes (71): leftOut(), Side, COLOUR_NAMES, acceptStated(), applyContacts(), applyContentReply(), askedToKeep(), blockSize() (+63 more)

### Community 19 - "generate/page.tsx"
Cohesion: 0.08
Nodes (34): AdvancedTrace, clampManualSelection(), Experience, GENERATE_STEPS, GeneratePage(), answerEmployerQuestion(), generate(), getFinalIndices() (+26 more)

### Community 20 - "bind.ts"
Cohesion: 0.06
Nodes (66): assertAll(), assertComplete(), bindElement(), bindLayout(), bindTree(), blocksFor(), BoundPage, buildFromLayout() (+58 more)

### Community 21 - "generate/cover-letter/route.ts"
Cohesion: 0.10
Nodes (40): maxDuration, POST(), POST(), generateWithFallback(), tryGenerate(), maxDuration, ModelName, POST() (+32 more)

### Community 22 - "reportFailure"
Cohesion: 0.13
Nodes (26): dynamic, GET(), maxDuration, runtime, digest(), isCronRequest(), pokeSweep(), live (+18 more)

### Community 23 - "market-analyst.ts"
Cohesion: 0.19
Nodes (24): buildFallbackJobUnderstanding(), extractJobUnderstandingWithLlm(), filterKeywordCandidates(), isLikelyNoiseToken(), jobUnderstandingSchema, JobUnderstandingValidated, mergeKeywordsForAts(), normalizeUnderstanding() (+16 more)

### Community 24 - "documents/types.ts"
Cohesion: 0.04
Nodes (81): Fixture, fixtureFile, fixtures, results, Fixture, main(), proofMisses, Result (+73 more)

### Community 25 - "documents/agent.ts"
Cohesion: 0.04
Nodes (87): applyWants(), briefReply, checkWording(), COLOURFUL, CONTACT_FIELDS, contactFields, contentForPrompt(), designPage() (+79 more)

### Community 26 - "session/[id]/route.ts"
Cohesion: 0.11
Nodes (30): dynamic, GET(), runtime, ACTIVE_STAGES, canTransition(), countStages(), deriveSessionPhase(), isRunStalled() (+22 more)

### Community 27 - "inbox.ts"
Cohesion: 0.18
Nodes (15): answerSchema, dynamic, runtime, answerOpenQuestion(), groupKeyFor(), groupOpenQuestions(), loadEntries(), loadOpenQuestions() (+7 more)

### Community 28 - "buildApiUrl"
Cohesion: 0.10
Nodes (30): bodyFont, displayFont, metadata, LoginPage(), handleSubmit(), redirectToAuthenticatedApp(), AppShell(), Footer() (+22 more)

### Community 29 - "package.json"
Cohesion: 0.04
Nodes (45): name, private, version, autoprefixer, domhandler, domutils, domutils-patched, eslint (+37 more)

### Community 30 - "service.ts"
Cohesion: 0.07
Nodes (60): dynamic, GET(), Params, runtime, dynamic, GET(), maxDuration, Params (+52 more)

### Community 31 - "ats-clients.ts"
Cohesion: 0.11
Nodes (29): ASHBY_TYPES, ashbyBoard(), ashbyBoardCache, AshbyField, AshbyJob, ashbyJobId(), ashbyToPosting(), AtsPostingDetail (+21 more)

### Community 32 - "search/types.ts"
Cohesion: 0.09
Nodes (33): CrawlFilters(), CrawlFiltersProps, employmentLabels, MATCH_FILTER_OPTIONS, MatchFilter, matchLabels, PLATFORM_FILTER_OPTIONS, PlatformFilter (+25 more)

### Community 33 - "json.ts"
Cohesion: 0.08
Nodes (23): zod, dynamic, GET(), list, money, runtime, schema, Snapshot (+15 more)

### Community 34 - "profile/page.tsx"
Cohesion: 0.07
Nodes (28): cleanString(), emptyProfile, ensureClientIds(), Experience, FieldProps, getListIdentity(), getTextSectionExploreContext(), hasTextSectionExploreEvidence() (+20 more)

### Community 35 - "normalizeInline"
Cohesion: 0.21
Nodes (32): contactLines(), contactParts(), createDrawContext(), box(), bullets(), ensure(), newPage(), paragraph() (+24 more)

### Community 36 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 37 - "context.ts"
Cohesion: 0.32
Nodes (16): buildSourceHash(), createEmptySnapshot(), DEFAULT_CONTROL_ROOM_PREFERENCES, deriveCandidateFacts(), deriveProofPoints(), deriveStoryBank(), deriveTargetRoles(), loadUserContextSnapshot() (+8 more)

### Community 38 - "alerts.ts"
Cohesion: 0.10
Nodes (25): dynamic, GET(), runtime, dynamic, GET(), runtime, recordSearchLead(), JobLead (+17 more)

### Community 39 - "discovery.ts"
Cohesion: 0.11
Nodes (24): ATS_PROVIDERS, AtsIdentity, AtsPosting, companySlugCandidates(), detectAts(), ATS_DIRECTORY, DirectoryBoard, isJobBoardUrl() (+16 more)

### Community 40 - "jobs/[id]/page.tsx"
Cohesion: 0.07
Nodes (55): COVER, Fit, JobDocuments(), JobPage(), VERDICT, OffersPage(), Filter, JobsPage() (+47 more)

### Community 41 - "dependencies"
Cohesion: 0.05
Nodes (44): dependencies, bcrypt, cheerio, css-tree, domhandler, domutils, domutils-patched, @fontsource/arimo (+36 more)

### Community 42 - "lib/client.ts"
Cohesion: 0.07
Nodes (60): Icon(), paths, Chat(), keyDown(), send(), Props, SUGGESTIONS, CreateDocument() (+52 more)

### Community 43 - "UserContext.ts"
Cohesion: 0.13
Nodes (14): CandidateFact, CandidateFactSchema, StoryBankItem, StoryBankItemSchema, CalibrationSchema, CompensationPreferencesSchema, ControlRoomPreferencesSchema, CultureSignalSchema (+6 more)

### Community 44 - "next"
Cohesion: 0.07
Nodes (11): next, metadata, metadata, Props, metadata, metadata, metadata, metadata (+3 more)

### Community 45 - "devDependencies"
Cohesion: 0.12
Nodes (16): devDependencies, autoprefixer, eslint, eslint-config-next, @eslint/eslintrc, postcss, sucrase, tailwindcss (+8 more)

### Community 46 - "http/route.ts"
Cohesion: 0.08
Nodes (48): bcrypt, dynamic, GET(), maxDuration, runtime, dynamic, POST(), runtime (+40 more)

### Community 47 - "engine.ts"
Cohesion: 0.08
Nodes (57): dynamic, maxDuration, POST(), runtime, autoApproveReady(), hasUsableProfile(), mergePreferences(), buildRoleMatcher() (+49 more)

### Community 48 - "messageOf"
Cohesion: 0.05
Nodes (57): metadata, run(), saveNotes(), Batch, NewJobsPage(), Answer, Answers(), act() (+49 more)

### Community 49 - "photo/route.ts"
Cohesion: 0.24
Nodes (9): DELETE(), dynamic, GET(), PUT(), runtime, deletePhoto(), PICTURE_BYTES, PICTURE_PROBLEM (+1 more)

### Community 50 - "career/types.ts"
Cohesion: 0.08
Nodes (38): applyHardGuardrails(), contextJson(), dimensionScoreSchema, ensureGapCodes(), gapSchema, buildRequirementMatches(), candidateKeywordPool(), LeadLike (+30 more)

### Community 51 - "cn"
Cohesion: 0.06
Nodes (55): react, AutoApplyPage(), ResumeGate(), SECTION_LINKS, BriefStep(), MatchesStep(), StepDef, Stepper() (+47 more)

### Community 52 - "src/middleware.ts"
Cohesion: 0.48
Nodes (4): isCrossOriginMutation(), SAFE_METHODS, config, middleware()

### Community 53 - "reader/route.ts"
Cohesion: 0.33
Nodes (5): dynamic, GET(), maxDuration, Params, runtime

### Community 54 - "scripts"
Cohesion: 0.07
Nodes (27): scripts, agent, agent:fill, build, dev, eval:letters, lint, samples:styles (+19 more)

### Community 55 - "outcomes.ts"
Cohesion: 0.07
Nodes (50): RFC-5545, dynamic, GET(), runtime, OutcomesPage(), Table(), CalendarLinks(), buildIcs() (+42 more)

### Community 56 - "security/harness.ts"
Cohesion: 0.15
Nodes (10): jsonwebtoken, runSuite(), TestCase, request, API_ROOT, forged, METHODS, PUBLIC_ROUTES (+2 more)

### Community 57 - "tracker.ts"
Cohesion: 0.09
Nodes (40): dynamic, runtime, autoSelect(), stageRank(), appliedLeads(), Claim, claimSubmission(), elsewhere() (+32 more)

### Community 58 - "agent-run.ts"
Cohesion: 0.06
Nodes (57): mongoose, main(), wait(), AgentMode, agentApplyJob(), AgentRunOutcome, agentShouldSkip(), isStopped() (+49 more)

### Community 60 - "eslint.config.mjs"
Cohesion: 0.33
Nodes (5): compat, __dirname, eslintConfig, __filename, @eslint/eslintrc

### Community 61 - "cover-letter-service.ts"
Cohesion: 0.06
Nodes (59): main(), PREPARE_HARD_DEADLINE_MS, PREPARE_START_CUTOFF_MS, buildRecordLetter(), CLAIM_LEXICON, COVER_LETTER_MODELS, CoverLetterAgentResult, CoverLetterPipelineArgs (+51 more)

### Community 62 - "generateJsonSafe"
Cohesion: 0.47
Nodes (10): generateJsonSafe(), getModel(), cascadeTests(), Fetch, keyOf(), main(), makeStream(), ok() (+2 more)

### Community 63 - "search/run-tests.ts"
Cohesion: 0.10
Nodes (24): cleanText(), inferEmploymentType(), inferWorkplaceMode(), parsePostedAgeDays(), passesPostFilters(), WORD_NUMBERS, wordToNumber(), AUTOMATIC_RETRY_MESSAGE (+16 more)

### Community 64 - "vercel.json"
Cohesion: 0.17
Nodes (11): buildCommand, devCommand, framework, installCommand, outputDirectory, schedules, sweep, $schema (+3 more)

### Community 65 - "profile-import.ts"
Cohesion: 0.20
Nodes (16): mammoth, dynamic, maxDuration, POST(), runtime, readBoundedBytes(), cleanText(), detectImportMimeType() (+8 more)

### Community 66 - "decisions.ts"
Cohesion: 0.26
Nodes (11): LEVEL_WORDS, LevelName, levelOf(), LEVELS, DecideOptions, isAmbiguousTitle(), LEVEL_CHOICES, LEVEL_NAMES (+3 more)

### Community 67 - "auto-apply/browser.ts"
Cohesion: 0.29
Nodes (6): pageBlockers(), detectAutomationBlockers(), isKnownJobPlatformUrl(), JOB_PLATFORM_HOST_PATTERNS, toComputerScreenshotOutput(), toResponsesImagePart()

### Community 68 - "ProfilePage"
Cohesion: 0.14
Nodes (26): actionError(), createClientId(), hydrateProfile(), ProfilePage(), addExperience(), addProject(), commitProfile(), copyExperience() (+18 more)

### Community 72 - "withSession"
Cohesion: 0.06
Nodes (70): DELETE(), dynamic, GET(), PATCH(), runtime, PUT(), dynamic, maxDuration (+62 more)

### Community 73 - "0004. Gate two-column reading order page by page"
Cohesion: 0.20
Nodes (9): 0004. Gate two-column reading order page by page, Consequences, Context, Decision, Good, Keep the multi-page exemption, Limits, Options considered (+1 more)

### Community 74 - "layout.ts"
Cohesion: 0.05
Nodes (93): mergeStyle(), drawShape(), f(), icon(), ICONS, pageLayer(), Expected, blend() (+85 more)

### Community 75 - "experience-ordering.ts"
Cohesion: 0.19
Nodes (19): normalizeExperienceTimeline(), buildMetadata(), cleanTimelineValue(), compareExperiencesByRecency(), deriveExperienceOrderingMetadata(), ExperienceOrderingMetadata, isValidDateParts(), MONTHS (+11 more)

### Community 76 - "profile-merge.ts"
Cohesion: 0.19
Nodes (17): mergeImportedProfile(), applyImportedData(), importText(), compareScalars(), Difference, Job, key(), newJobs() (+9 more)

### Community 77 - "fallback.ts"
Cohesion: 0.47
Nodes (5): buildFallbackQuery(), discoverFallbackUrls(), extractDuckDuckGoCandidateUrls(), SOURCE_DOMAINS, SOURCE_HINTS

### Community 78 - "run.ts"
Cohesion: 0.04
Nodes (63): main(), probe(), liveDeps, ModelRequest, contentHash(), boldForField(), RenderRequest, advanceRun() (+55 more)

### Community 79 - "Auto Apply: strict quality metrics"
Cohesion: 0.06
Nodes (35): Auto Apply: strict quality metrics, Autonomy round (2026-11-10): local run with real NIM calls, Closure (2026-11-09), Cross-field test: other CVs, not only the AI-engineer profile (2026-11-08), Decision on the live cases (2026-11-09), Dense posting-style phrasing: diagnosis (2026-11-09), Dummy accounts on a local production build, and the fixes they found (2026-11-08), Empty, thin and Vietnamese cases on a local production build of the latest main (2026-11-08) (+27 more)

### Community 80 - "0001. 28 December owner scope for the audit mission"
Cohesion: 0.04
Nodes (42): 0001. 28 December owner scope for the audit mission, Bad, Consequences, Context, Decision, First slice only, Free HTML/CSS layout, Good (+34 more)

### Community 81 - "auto-apply/run-tests.ts"
Cohesion: 0.07
Nodes (65): rememberTyped(), speaksForApplicant(), autoApprovalBlockers(), buildCandidateSummary(), candidateContact(), clean(), LooseProfile, totalExperienceYears() (+57 more)

### Community 82 - "extras-tests.ts"
Cohesion: 0.08
Nodes (35): @napi-rs/canvas, extractJsonCandidate(), readJson(), reviewPages(), findBlock(), Layout, settlePhoto(), readLenientJson() (+27 more)

### Community 83 - "jev/client.ts"
Cohesion: 0.11
Nodes (27): main(), ALLOWED_MODELS, answerSchema, bump(), cacheKey(), decideChoice(), decideChoices(), getJevStats() (+19 more)

### Community 84 - "User.ts"
Cohesion: 0.10
Nodes (22): groundFeedback(), MAX_ANSWER_CHARS, PLAIN_ADVICE, PracticeFeedback, reviewAnswer(), same(), schema, STAR_PARTS (+14 more)

### Community 85 - "auto-apply/agent.ts"
Cohesion: 0.10
Nodes (29): AgentStatus, ApplyAgentArgs, attachCoverLetter(), attachResume(), BLOCKER_MESSAGES, buildResumeHtml(), clickRadioOption(), clickYesNo() (+21 more)

### Community 86 - "cover-letter.ts"
Cohesion: 0.09
Nodes (28): buildCoverLetterPrompt(), buildEmployerQuestionPrompt(), buildQualificationsBlock(), cleanText(), CoverLetterItem, CoverLetterProfile, formatEvidencePromptBlock(), getCoverLetterContactDetails() (+20 more)

### Community 87 - "profile-decisions.ts"
Cohesion: 0.14
Nodes (25): ANGLE_HINT, ANGLES, ANSWER_SUPPORT, ask(), budgetFor(), chooseLetterAngle(), clip(), clipSafe() (+17 more)

### Community 88 - "Configuration reference"
Cohesion: 0.08
Nodes (25): 10. ESLint, 11.1 PostCSS, 11.2 `tailwind.config.ts`, 11.3 Fonts, 11.4 Colour tokens and dark mode, 11. Tailwind CSS, PostCSS and theming, 12.1 Notes on the repository layout, 12. Other files (+17 more)

### Community 89 - "CV Assistant data models"
Cohesion: 0.08
Nodes (25): ApplicationEvent, ApplicationSubmission, Auto Apply, AutoApplyApplicationDraft, AutoApplyEvent, AutoApplyJobCandidate, AutoApplyMemory, AutoApplySession (+17 more)

### Community 90 - "3. Routes"
Cohesion: 0.09
Nodes (23): 1.1 Base path, 1.2 Sign-in, 1.3 Middleware, 1.4 Requests and responses, 1.5 Errors, 1.6 Rate limits, 1. Conventions, 2. Route summary (+15 more)

### Community 91 - "ClarificationQuestions.tsx"
Cohesion: 0.15
Nodes (12): answersFor(), ClarificationQuestions(), continueForward(), skipCurrent(), validateCurrent(), ClarificationAnswer, ClarificationQuestion, ClarificationQuestions (+4 more)

### Community 92 - "AI layer"
Cohesion: 0.09
Nodes (22): 10.1 Evidence items and contact details (`src/lib/cover-letter.ts`), 10.2 Prompt builders (`src/lib/cover-letter.ts`), 10.3 Input validation (`src/lib/generate/validation.ts`), 10.4 Clarification questions (`src/lib/generate/clarifications.ts`), 10.5 Claim check (`src/lib/generate/claim-check.ts`), 10.6 Auto Apply letters (`src/lib/cover-letter-service.ts`), 10.7 Advanced agent (`src/lib/cover-letter-advanced.ts`), 10. Prompts and guards (+14 more)

### Community 93 - "apiErrorText"
Cohesion: 0.14
Nodes (19): exportPdf(), selectRelevant(), PhotoDialog(), change(), shrink(), StyleDialog(), read(), upload() (+11 more)

### Community 94 - "inspect"
Cohesion: 0.83
Nodes (4): inspect(), index(), indexParentTree(), n()

### Community 95 - "ranking.ts"
Cohesion: 0.27
Nodes (13): createAutoApplyDedupeKey(), createAutoApplyExactDuplicateKey(), dedupeJobs(), fromSearchResult(), includesNormalized(), isPlaceholderCompany(), normalize(), PLACEHOLDER_COMPANIES (+5 more)

### Community 96 - "jd.ts"
Cohesion: 0.16
Nodes (22): fetchJson(), fetchText(), getGreenhouse(), getPostingDetail(), greenhouseQuestions(), htmlToText(), timeoutSignal(), safeHttpUrl() (+14 more)

### Community 97 - "flow-order-probe.ts"
Cohesion: 0.21
Nodes (10): Flow, flowOrder(), FlowResult, Hit, normal(), a, b, cases (+2 more)

### Community 98 - "enhance/route.ts"
Cohesion: 0.22
Nodes (18): maxDuration, POST(), buildExploreContextBlock(), buildTextSectionPrompt(), BuildTextSectionPromptParams, cleanText(), formatEducation(), formatExperiences() (+10 more)

### Community 99 - "Architecture"
Cohesion: 0.11
Nodes (19): 10. Checks on generated text, 11. State kept in memory, 12. Known limits, 1. System view, 2. Pages, 3. Module map, 4. How a request is handled, 5. Sign-in and sessions (+11 more)

### Community 100 - "ats-report.ts"
Cohesion: 0.23
Nodes (9): AtsReport(), AtsCheck(), check(), base64(), AtsReport, cache, JobKeyword, ProfileLike (+1 more)

### Community 101 - "public-url.ts"
Cohesion: 0.18
Nodes (16): jobPatchSchema, assertPublicUrl(), BLOCKED_NAMES, BLOCKED_SUFFIXES, GuardedFetchOptions, guardedFetchText(), ipv4ToInt(), isPrivateAddress() (+8 more)

### Community 102 - "enhance-targeted/route.ts"
Cohesion: 0.18
Nodes (14): maxDuration, POST(), requestSchema, figures(), inventedFigures(), keepOriginalIfInvented(), buildHighImpactRewritePrompt(), BulletRange (+6 more)

### Community 103 - "playwright-core"
Cohesion: 0.12
Nodes (8): playwright-core, base, base, base, base, fixture, base, fixture

### Community 104 - "agent-e2e.ts"
Cohesion: 0.15
Nodes (14): AutofillPack, Case, CASES, formServer(), LEVELS, main(), pack(), page() (+6 more)

### Community 105 - "Auto Apply engine"
Cohesion: 0.12
Nodes (16): 10. Submission ledger, 11. Autofill pack, 12. Limits and constants, 13. Tests, 14. Known gaps, 1. Modules, 2. Runs, 3. The pipeline (+8 more)

### Community 106 - "redact.ts"
Cohesion: 0.21
Nodes (15): accentFree(), escapeRegExp(), knownHandles(), LABELLED_ID, letters(), maskDigitGroups(), maskReferees(), PATTERNS (+7 more)

### Community 107 - "figures.ts"
Cohesion: 0.20
Nodes (11): Figure, ORDINALS, PARTS, readFigures(), readNumber(), SCALE, SHORT_SCALE, SMALL (+3 more)

### Community 108 - "SearchSource"
Cohesion: 0.18
Nodes (15): isAutomaticRetry(), sourceFailureCopy(), sourceVisualClass(), sourceVisualLabel(), sourceVisualStatus, chipClass(), PlatformPicker(), PlatformPickerProps (+7 more)

### Community 109 - "career/run-tests.ts"
Cohesion: 0.11
Nodes (19): answerEmployerQuestionFromGroundTruth(), classifyEmployerQuestion(), sensitivePatterns, buildGroundTruthOptions(), clean(), flattenGroundTruthText(), GroundTruthExperience, GroundTruthProfile (+11 more)

### Community 110 - "[jobId]/cover-letter/route.ts"
Cohesion: 0.12
Nodes (25): bodySchema, dynamic, maxDuration, runtime, dynamic, GET(), runtime, dynamic (+17 more)

### Community 111 - "JobLead.ts"
Cohesion: 0.30
Nodes (13): JobLeadSchema, main(), call(), Handler, later, openDatabase(), person(), runSuite() (+5 more)

### Community 112 - "0005. Omit an unchecked letter sentence with no clear sole-source match"
Cohesion: 0.20
Nodes (9): 0005. Omit an unchecked letter sentence with no clear sole-source match, Apply the held correspondence prototype, Consequences, Context, Decision, Good, Keep sole-source substitution, Limits (+1 more)

### Community 113 - "agency.ts"
Cohesion: 0.33
Nodes (14): actionKey(), collaborated(), Frame, helpers(), negative(), negativePassive(), others(), parts() (+6 more)

### Community 114 - "useResumeStudio.ts"
Cohesion: 0.12
Nodes (18): ResumePage(), useHandoffJob(), option(), STYLE_OPTIONS, AccentColor, Experience, Look, Project (+10 more)

### Community 115 - "profile-tests.ts"
Cohesion: 0.20
Nodes (7): JevConfig, BASE, Call, CTX, ITEMS, OFF, PROFILE

### Community 116 - "runApplyAgent"
Cohesion: 0.22
Nodes (14): blockerMessage(), canGoOn(), carries(), confirmationIn(), findButton(), formSignature(), guardSubmit(), isWrite() (+6 more)

### Community 117 - "Contributing guide"
Cohesion: 0.15
Nodes (13): 10. What not to commit, 11. Documentation, 1. Repository layout, 2. Getting started, 3. Conventions, 4. Adding an API route, 5. Adding a page, 6. Adding a model (+5 more)

### Community 118 - "Documents"
Cohesion: 0.15
Nodes (13): Changes that code makes, Changing words by hand, Copies for forms and Word, Copying a style, Documents, Guards added after live rounds, How a cover letter is checked, How a request becomes a page (+5 more)

### Community 119 - "resume-render-tests.ts"
Cohesion: 0.17
Nodes (13): ResumePdfProfile, ResumeRenderRequest, nurse, people, Box, boxes, HEADINGS, plain() (+5 more)

### Community 120 - "playwright"
Cohesion: 0.43
Nodes (4): playwright, applicationBrowser(), launch(), profileDir()

### Community 121 - "Cover letters and employer answers"
Cohesion: 0.17
Nodes (12): 10. Tests, 1. Using it, 2. Where things are, 3. Choosing the evidence, 4. Optional questions, 5. Writing, 6. Checking claims, 7. Copy and PDF (+4 more)

### Community 122 - "Job search"
Cohesion: 0.17
Nodes (12): 1. Using it, 2. Where things are, 3. How a search runs, 4. Boards, 5. Filters, 6. What is stored, 7. Instructions and questions, 8. Known limitations (+4 more)

### Community 123 - "Deployment and operations"
Cohesion: 0.18
Nodes (11): 1. What you need, 2. Vercel, 3. Your own server, 4. Base path, 5. Function durations, 6. Native and packaged files, 7. Security, 8. Operations (+3 more)

### Community 124 - "Auto Apply"
Cohesion: 0.18
Nodes (11): 1. The four steps, 2. Brief, 3. Matches, 4. Review, 5. Apply, 6. Standing and remembered answers, 7. When something stops, 8. Safety and privacy (+3 more)

### Community 125 - "Profile"
Cohesion: 0.18
Nodes (11): 1. Using it, 2. Where things are, 3. Fields, 4. Import, 5. Rewriting, 6. Saving, 7. Who uses the profile, 8. Known limitations (+3 more)

### Community 126 - "Testing and quality guide"
Cohesion: 0.18
Nodes (11): 1. Quick reference, 2. How the tests run, 3. Suites that need a database or a browser, 4. Continuous integration, 5. Live scripts, 6. Letter evaluation, 7. What to run after a change, 8. Manual checks (+3 more)

### Community 127 - "agent-fill.ts"
Cohesion: 0.14
Nodes (14): arg(), Field, flag(), main(), Pack, typeIntoCombobox(), ashbyPack, ghPack (+6 more)

### Community 128 - "stream/route.ts"
Cohesion: 0.22
Nodes (10): dynamic, maxDuration, POST(), runtime, completePersistedSearchCampaign(), createPersistedSearchCampaign(), buildSearchInstructionContext(), mergeSearchInstructionExpansion() (+2 more)

### Community 129 - "Verification run log"
Cohesion: 0.22
Nodes (8): Cover-letter eval failures (Promptfoo, 2026-11-07), Data written by these runs, Defects investigated and fixed (committed as 51bd429), Job Search findings (live run), Not verified, Results by flow, Setup, Verification run log

### Community 130 - "fillField"
Cohesion: 0.48
Nodes (6): clearPresets(), accessibleName(), fillField(), same(), squash(), isOptionalContact()

### Community 131 - "Resume Lab"
Cohesion: 0.25
Nodes (8): API, How a PDF is made, Known limits, Layouts, Resume Lab, Tests, The page, What AI may change

### Community 132 - "grounding-lexical-experiment.ts"
Cohesion: 0.29
Nodes (6): aliases, Fixture, results, rows, stop, words()

### Community 133 - "jobs/route.ts"
Cohesion: 0.36
Nodes (8): dynamic, GET(), runtime, applicationsFor(), InvalidHistoryCursor, listFound(), listJobHistory(), listTracked()

### Community 134 - "lib/auto-apply/types.ts"
Cohesion: 0.21
Nodes (11): answerQuestionSchema, AutoApplyFilters, autoApplyFiltersSchema, AutoApplyMode, autoApplyModeSchema, autoApplyStatusSchema, createAutoApplySessionSchema, defaultAutoApplyFilters (+3 more)

### Community 135 - "embed-noto-sans-fonts.ts"
Cohesion: 0.40
Nodes (4): @pdf-lib/fontkit, FONTS_DIR, NOTO_SANS_BOLD, NOTO_SANS_REGULAR

### Community 136 - "copy/route.ts"
Cohesion: 0.18
Nodes (10): dynamic, maxDuration, Params, runtime, TYPES, dynamic, GET(), Params (+2 more)

### Community 137 - "Application agent"
Cohesion: 0.29
Nodes (7): Application agent, Choosing how much it does, How one application goes (`agent.ts`), Rules that hold in every mode, Running it, Tests, When it needs the applicant (`held-tabs.ts`)

### Community 138 - "My jobs"
Cohesion: 0.29
Nodes (7): Limits, My jobs, One job, Tests, Tracking a job, What is working, Where things are

### Community 139 - "new/route.ts"
Cohesion: 0.24
Nodes (9): dynamic, GET(), id, POST(), runtime, schema, asResult(), listNew() (+1 more)

### Community 140 - "Synthetic cover-letter “no claim” diagnostic"
Cohesion: 0.33
Nodes (5): Ambiguous or policy-sensitive cases, CLAIM (12), NO_CLAIM (12), Suggested report format, Synthetic cover-letter “no claim” diagnostic

### Community 141 - "overrides"
Cohesion: 0.33
Nodes (6): overrides, css-what, domutils, parse5, postcss, sharp

### Community 142 - "next.config.ts"
Cohesion: 0.29
Nodes (5): configuredBasePath, contentSecurityPolicy, documentFiles, nextConfig, securityHeaders

### Community 143 - "domutils/package.json"
Cohesion: 0.33
Nodes (5): description, exports, name, type, version

### Community 144 - "Mission log"
Cohesion: 0.40
Nodes (4): ADR index, Definition of done for a slice, Mission log, TODO

### Community 148 - "held-tabs.ts"
Cohesion: 0.21
Nodes (13): AgentResult, findForm(), heldValues(), inspectHeldPage(), visibleFieldCount(), showNotice(), Entry, HeldTab (+5 more)

### Community 149 - "Fit check pipeline"
Cohesion: 0.67
Nodes (3): Fields, Fit check pipeline, Steps

### Community 168 - "pdfToImages"
Cohesion: 0.33
Nodes (6): dynamic, GET(), Params, runtime, pdfToImages(), keep()

### Community 169 - "layoutTitle"
Cohesion: 0.33
Nodes (6): stripMarkdownForPdf(), layoutTitle(), measureBulletsHeight(), measureItemHeight(), splitBullets(), splitBulletSource()

### Community 170 - "reader.ts"
Cohesion: 0.67
Nodes (5): expectedText(), judgeReading(), readAcross(), readerView, squash()

## Knowledge Gaps
- **1543 isolated node(s):** `__filename`, `__dirname`, `compat`, `eslintConfig`, `Fixture` (+1538 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1738 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **15 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `react` connect `cn` to `search/types.ts`, `profile/page.tsx`, `ats-report.ts`, `jobs/[id]/page.tsx`, `ApplyStep.tsx`, `lib/client.ts`, `messageOf`, `search/page.tsx`, `useResumeStudio.ts`, `generate/page.tsx`, `apiErrorText`, `ClarificationQuestions.tsx`, `buildApiUrl`, `package.json`?**
  _High betweenness centrality (0.072) - this node is a cross-community bridge._
- **Why does `zod` connect `json.ts` to `schema.ts`, `lib/auto-apply/types.ts`, `ai-coaching.ts`, `documents/grounding.ts`, `new/route.ts`, `connectToDatabase`, `content-tests.ts`, `market-analyst.ts`, `documents/agent.ts`, `inbox.ts`, `package.json`, `service.ts`, `http/route.ts`, `career/types.ts`, `tracker.ts`, `withSession`, `extras-tests.ts`, `jev/client.ts`, `User.ts`, `jd.ts`, `ats-report.ts`, `enhance-targeted/route.ts`, `[jobId]/cover-letter/route.ts`?**
  _High betweenness centrality (0.061) - this node is a cross-community bridge._
- **Why does `mongoose` connect `agent-run.ts` to `profile/route.ts`, `documents/grounding.ts`, `jobs/fit.ts`, `connectToDatabase`, `generate/cover-letter/route.ts`, `reportFailure`, `session/[id]/route.ts`, `package.json`, `service.ts`, `alerts.ts`, `UserContext.ts`, `http/route.ts`, `engine.ts`, `outcomes.ts`, `tracker.ts`, `withSession`, `run.ts`, `extras-tests.ts`, `User.ts`, `JobLead.ts`?**
  _High betweenness centrality (0.058) - this node is a cross-community bridge._
- **What connects `__filename`, `__dirname`, `compat` to the rest of the system?**
  _1543 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `sources.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.0965166908563135 - nodes in this community are weakly interconnected._
- **Should `sanitise.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.1067193675889328 - nodes in this community are weakly interconnected._
- **Should `profile/route.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.12804878048780488 - nodes in this community are weakly interconnected._