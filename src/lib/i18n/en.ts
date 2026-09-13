// English dictionary — the default locale (D-i18n, quick task 260807-gvq).
//
// Client-only i18n: a plain TypeScript object consumed through `useT()`. No
// `next-intl`, no middleware, no locale route segments — D-21 (static export,
// client components, no router) forbids all three.
//
// NOTE: spec identifiers (`nombre`, `unidad`, `dominio`, `descripcion`,
// `metadatos`, `costo`, `barato`, `caro`, `soft`, `hard`, …) are persisted data
// keys and are NEVER translated. Only the labels around them live here.

export const en = {
  common: {
    back: "Back",
    cancel: "Cancel",
    retry: "Retry",
    delete: "Delete",
    save: "Save",
    close: "Close",
    loading: "Loading…",
    open: "Open",
    search: "Search",
    create: "Create",
    apply: "Apply",
    discard: "Discard",
  },
  settings: {
    language: {
      label: "Language",
      english: "English",
      spanish: "Español",
      helper:
        "Applies to the Domain Models section. Other sections follow as they are migrated.",
    },
  },
  domainModels: {
    nav: {
      label: "Domain Models",
    },
    errors: {
      registryUnavailable: "The Domain Model registry could not be read",
      conflictImmutable: "That version already exists with different content",
      registryIntegrity: "The registry does not match what is on disk",
      notFound: "That Domain Model version does not exist",
      templateUnknown: "That template is not available",
      publishFailed: "The Domain Model could not be published",
      deleteFailed: "The Domain Model could not be deleted",
      instantiateFailed: "The template could not be instantiated",
      providerFailed: "The AI provider did not answer",
      networkFailed: "The backend is unreachable",
    },
    validation: {
      title: "Invalid spec — fix before continuing",
      too_short: "Needs at least one entry.",
      missing: "This field is required.",
      string_too_short: "This text cannot be empty.",
      value_error: "The value does not satisfy this field's rule.",
      literal_error: "Only one of the allowed values is accepted here.",
      int_parsing: "Expected a whole number.",
      float_parsing: "Expected a number.",
      extra_forbidden: "This key does not belong to the spec.",
    },
    client: {
      technicalDetail: "Backend detail",
      retryHint: "Check that the backend is running, then try again.",
      bumpVersionHint:
        "Published versions are never overwritten. Raise the version number (for example {version} → a higher one) and save again.",
    },
    list: {
      title: "Domain Models",
      intro:
        "A Domain Model is a versioned, immutable artifact that encodes one piece of physics: its design variables, the quantities it returns, its graded feasibility rules, its validity envelope, and the sandboxed Python that computes it. Publishing mints a permanent name@version. Designers, pipelines and the agent all reference that exact string, so a run can always be traced back to the physics it used.",
      searchPlaceholder: "Search by name or domain",
      sortLabel: "Sort by",
      sortName: "Name",
      sortVersions: "Version count",
      sortDomain: "Domain",
      newModel: "New Domain Model",
      noResults: "No Domain Model matches “{query}”.",
      clearSearch: "Clear search",
      countLabel: "{count} of {total} models",
      errorHint:
        "Check that the local backend is running, then retry. Nothing was lost — the registry lives on disk.",
      empty: {
        title: "You don't have any Domain Models yet",
        body: "Install the turbomachinery template from Templates, or start from scratch by declaring your design variables, quantities of interest, constraints and validity envelope.",
        templates: "Go to Templates",
        scratch: "Create from scratch",
      },
      dialog: {
        title: "New Domain Model",
        description:
          "Pick a name and the first version. The name is the identifier other artifacts reference; the version is immutable once published.",
        nameLabel: "Name",
        namePlaceholder: "compressor-stage",
        versionLabel: "Initial version",
        versionPlaceholder: "0.1.0",
        nameRequired: "Write a name for the Domain Model.",
        nameTaken: "A Domain Model with that name already exists.",
        versionRequired: "Write an initial version, for example 0.1.0.",
        submit: "Open editor",
      },
    },
    card: {
      versionOne: "version",
      versionOther: "versions",
      domain: "domain",
      hash: "hash",
      schema: "schema",
      open: "Open",
      actionsLabel: "Domain Model actions",
      deleteTitle: "Delete Domain Model",
      deleteBodyOne:
        "This removes ‘{name}’ and its {count} version from the local registry. Designers that reference it by name@version will stop resolving it and their runs will fail with an explicit error. This cannot be undone.",
      deleteBodyOther:
        "This removes ‘{name}’ and all {count} versions from the local registry. Designers that reference it by name@version will stop resolving it and their runs will fail with an explicit error. This cannot be undone.",
      deleteConfirm: "Delete Domain Model",
      deleting: "Deleting…",
      deleted: "Domain Model deleted: {name}",
    },
    phy: {
      badge: "Phy model · {name}",
      invoked: "its physics lives in the ported CLI — it is invoked, not edited",
      open: "Open in Phy Models",
      readOnlyHint:
        "Derived from the {name} CLI: these fields are not edited in Studio (the ported source is the authority).",
    },
    detail: {
      back: "Back to Domain Models",
      tabVersions: "Versions",
      tabEditor: "Editor",
      colVersion: "version",
      colHash: "hash",
      colDomain: "domain",
      latestLabel: "latest published",
      immutableNote:
        "Every published version is immutable — you never edit a version, you publish a new one.",
    },
    editor: {
      unsaved: "Unsaved changes",
      versionEyebrow: "version",
      schemaTitle: "The backend schema this editor is generated from (D-39)",
      immutableNote: "Every published version is immutable.",
      publishing: "Publishing…",
      publish: "Save Domain Model",
      published: "Domain Model published: {ref}",
      sections: {
        core: {
          title: "Model",
          eyebrow: "core",
          help: "A Domain Model is one piece of physics, packaged so the rest of the platform can use it. Saving publishes an immutable name@version: Designers, pipelines and the agent reference that exact string, and it can never change afterwards. To correct something you publish a higher version.",
          domainLabel: "dominio",
          domainPlaceholder: "e.g. turbomaquinas",
          domainHelp:
            "The family this model belongs to (turbomaquinas, combustion, …). It groups the registry and is a persisted data key, so keep it short and stable.",
          descriptionLabel: "descripción",
          descriptionHelp:
            "One or two sentences on what this model computes and where it is trustworthy. This is what a colleague reads before choosing it.",
        },
        theta: {
          title: "Design variables (θ)",
          eyebrow: "bounds = envelope",
          help: "The knobs the design engine is allowed to move. Each one needs a unit and a min/max, and those bounds ARE the validity envelope — the engine never proposes a θ outside them.",
          namePlaceholder: "name",
          unitPlaceholder: "unit",
          unitHelp:
            "Declare a real unit (m, kg/s, K, -). Units are forced into the agent's context, so a wrong or empty unit produces wrong reasoning downstream.",
          boundsHelp:
            "Min and max define this variable's slice of the validity envelope. The design engine never proposes a value outside the range, and points far outside are rejected as extrapolation rather than silently evaluated.",
          removeLabel: "Remove design variable",
          add: "Add design variable",
        },
        qois: {
          title: "Quantities of interest (QoIs)",
          help: "What the forward model returns for each θ. Every QoI declared here must appear in every record the forward hook produces — the backend checks it and fails loudly if one is missing.",
          namePlaceholder: "name",
          unitPlaceholder: "unit",
          transformHelp:
            "Choose log when the quantity is strictly positive and spans orders of magnitude, so the surrogate models its logarithm instead of the raw value. Otherwise leave none.",
          removeLabel: "Remove QoI",
          add: "Add QoI",
        },
        constraints: {
          title: "Graded constraints",
          eyebrow: "g ≤ 0 ⇔ feasible",
          help: "Constraints here are never boolean. The forward hook returns a margin g for each one, and g ≤ 0 means feasible. Grading is what lets candidates be ranked by how badly they violate, instead of being thrown away as a flat 'infeasible'.",
          namePlaceholder: "name",
          unitPlaceholder: "unit",
          descriptionPlaceholder:
            "direction and threshold, e.g. 'surge margin at least 10% → g = 0.10 − margin'",
          removeLabel: "Remove constraint",
          add: "Add constraint",
        },
        envelope: {
          title: "Validity envelope",
          eyebrow: "derived from θ",
          help: "Read-only. The min/max of every design variable are the envelope — edit them in the design variables section above. Anything outside is extrapolation, and the platform labels it as such rather than pretending the model still holds.",
        },
        ladder: {
          title: "Fidelity ladder",
          eyebrow: "cheap → expensive",
          help: "Levels ordered from cheap to expensive. The backend requires at least one level whose costo is barato, because that is the level a run always falls back to. When a run cannot reach the level it asked for, it is reported as a labelled degradation instead of quietly returning cheaper numbers.",
          namePlaceholder: "level name",
          descriptionPlaceholder: "what this level actually evaluates",
          costHelp:
            "barato = the fast, always-available level (analytic, correlation). caro = the expensive one (CFD, FEA). At least one barato level is required.",
          removeLabel: "Remove fidelity level",
          add: "Add level",
        },
        ml: {
          title: "ML configuration — Domain Model defaults",
          eyebrow: "D-50",
          help: "The author's defaults for the surrogate the platform trains on this model. Every run may override them, and the override is recorded with the run — these are starting points, not a lock.",
        },
      },
    },
    hooks: {
      tabForward: "Forward model",
      tabResiduals: "Residuals",
      sandboxNotice:
        "This code always runs in Quasar's sandbox (physics-extras tier).",
      forwardEyebrow: "forward_src · θ → QoIs",
      featuresEyebrow: "features_src · optional",
      contractTitle: "The contract the sandbox enforces",
      contractInputs:
        "The sandbox gives your code np (NumPy, already imported) and a dict named inputs. Everything for the turn lives inside that dict — inputs[\"thetas\"] (a NumPy array with one row per evaluation and one column per declared design variable), inputs[\"fidelity\"], inputs[\"seed\"] and inputs[\"ctx\"] (which carries model_ref). There is no bare thetas name in scope: reading one raises NameError. Start with thetas = np.asarray(inputs[\"thetas\"], dtype=float).",
      contractForward:
        "The forward hook must assign outputs to a dict holding records: a list with exactly one entry per row of the θ matrix. Every entry must contain each declared QoI name, a g key whose value is a list of one float per declared constraint, and a non-empty source string. A shape violation surfaces as an actionable error — never as a silent success.",
      contractFeatures:
        "The optional features hook reads the same inputs dict and must assign outputs to a dict holding features: a 2-D array with one row per θ row. If you leave it empty, the platform normalises θ to the unit interval using your declared bounds.",
      contractExecution:
        "Execution facts: one subprocess per batch, a 120-second wall-clock cap, a memory cap, and a module allow-list. The editor is text only and never runs anything.",
      residualsHelp:
        "Residual terms (PINN). Each term uses a known template or your own fn_src, with a weight and a soft/hard kind.",
      templatePlaceholder: "— template —",
      weightLabel: "weight",
      removeTermLabel: "Remove residual term",
      addTerm: "Add term",
    },
    tour: {
      launch: "Guided tour",
      stepOf: "Step {current} of {total}",
      next: "Next",
      finish: "Finish",
      skip: "Skip",
      inviteTitle: "First time here?",
      inviteBody: "Take the 7-step tour of how a Domain Model is declared, tested and published.",
      inviteStart: "Start the tour",
      inviteDismiss: "Not now",
      steps: {
        hero: {
          title: "What a Domain Model is",
          body: "One piece of physics, packaged: the design variables it accepts, the quantities it returns, its feasibility margins, the region where it is valid, and the code that computes it. Publishing mints an immutable name@version — that exact string is what Designers, pipelines and the agent reference, so any run can be traced back to the physics behind it.",
        },
        toolbar: {
          title: "Finding and creating models",
          body: "Search filters by name and domain, and the sort control reorders the grid. There are two ways in: instantiate a first-party template from the Templates section for a working starting point, or start from scratch here and declare everything yourself.",
        },
        card: {
          title: "Reading a card",
          body: "The large numeral is how many immutable versions exist. Underneath you get the domain, the truncated SHA-256 of the latest version (hover for the full hash) and the schema version it was published against — enough to tell two similar models apart without opening either.",
        },
        editorTheta: {
          title: "Design variables and the envelope",
          body: "Each design variable needs a real unit and a min/max. Those bounds are not a suggestion: they ARE the validity envelope. The design engine never proposes a value outside them, and points far outside are labelled extrapolation instead of being quietly evaluated.",
        },
        hooks: {
          title: "The forward hook and the sandbox",
          body: "This is where you write the Python that turns θ into quantities of interest. Read the contract block above the editor: one record per θ row, every declared QoI present, a g list of one float per constraint, and a non-empty source. The editor never runs anything — execution happens in a separate sandboxed process on the backend, one invocation per batch, with a 120-second cap.",
        },
        testbench: {
          title: "Running the model",
          body: "The Test bench evaluates the published version from here: a single point, a 1-D sweep along one variable, or a random sample inside the envelope. You get the QoIs, a feasibility dot per row driven by the constraint margins, the source tag, any degradation the backend reports, and whatever your hook printed.",
        },
        quo: {
          title: "Drafting a spec with QUO",
          body: "Describe the physics in plain language and QUO returns a candidate spec. It arrives stamped inert by the server: nothing was executed, nothing was published. You review it, apply it to the editor if it is sound, and publish it yourself.",
        },
      },
    },
    testBench: {
      tab: "Test bench",
      title: "Run this Domain Model",
      help: "Evaluates the published version through the backend sandbox. Pick how the θ matrix is built, then run — the same endpoint handles all three modes.",
      modeSingle: "Single point",
      modeSweep: "Sweep",
      modeSample: "Random sample",
      modeSingleHelp:
        "One evaluation, with every design variable at the value you set. Prefilled at the midpoint of each declared range.",
      modeSweepHelp:
        "Steps one variable linearly from its min to its max while the others hold at their midpoints — a 1-D response curve, the fastest way to see whether the forward model is wired correctly.",
      modeSampleHelp:
        "Uniform draws inside the validity envelope. The seed makes the sample reproducible.",
      variableLabel: "Variable",
      pointsLabel: "Points",
      fidelityLabel: "Fidelity",
      seedLabel: "Seed",
      run: "Run",
      running: "Running…",
      sandboxNote:
        "The code ran in the backend sandbox as a separate process, with a 120-second cap. Nothing executed in your browser.",
      degradationTitle: "Degraded run",
      degradationBody:
        "The requested fidelity ‘{requested}’ was not reached. Reason reported by the backend: {reason}",
      colFeasible: "ok",
      colSource: "source",
      feasibleYes: "Feasible — every constraint margin is at or below zero",
      feasibleNo: "Infeasible — at least one constraint margin is positive",
      marginsLabel: "margins (g)",
      downloadCsv: "Download CSV",
      outputTitle: "Hook output (stdout / stderr)",
      emptyTitle: "No results yet",
      emptyBody: "Choose a mode and press Run to evaluate the published version.",
      noPublishedVersion:
        "This Domain Model has no published version yet. Save one from the Editor tab first.",
    },
    quo: {
      trigger: "Generate with QUO",
      title: "Describe the physics",
      placeholder:
        "e.g. A centrifugal compressor stage. Design variables: impeller diameter, rotational speed, blade angle. Quantities of interest: pressure ratio, isentropic efficiency, mass flow. Constraint: surge margin at least 10%.",
      privacy:
        "Only this text and the spec schema are sent to the provider — never your datasets or session state. The provider and API key are the ones already set in Settings; the key is never shown here and never returned by the backend.",
      generate: "Generate",
      generating: "Generating…",
      inertBadge: "Inert — agent proposal",
      inertBody:
        "Nothing was executed and nothing was published. The proposed code was only compiled inside the sandbox's guarded namespace to check it would be accepted at run time.",
      provenance: "origin: {origin} · verification_status: {status}",
      summaryTheta: "design variables",
      summaryQois: "QoIs",
      summaryConstraints: "constraints",
      summaryLadder: "fidelity levels",
      summaryResidual: "residual spec",
      residualYes: "included",
      residualNo: "none",
      codeLabel: "Proposed forward_src (read-only)",
      sandboxTitle: "The proposed code would be rejected at run time",
      sandboxBody:
        "It did not compile inside the sandbox's guarded namespace — usually a blocked import or a builtin that is not available there. Fix it in the editor after applying, or regenerate.",
      apply: "Apply to editor",
      applyBlocked:
        "Fix the validation and sandbox problems above before applying this draft.",
      applyNote:
        "Applying only loads the draft into the editor. You still pick the version and press Save yourself.",
      discard: "Discard",
      providerHint:
        "If no provider is configured yet, set one in Settings and try again.",
      emptyText: "Write a description first.",
    },
  },
  designWorkflows: {
    nav: {
      // Proper name chosen by the founder — identical in every locale.
      label: "Design",
    },
    list: {
      title: "Design Campaigns",
      intro:
        "Design campaigns anchored to a Domain Model: publish a versioned, immutable workflow, launch it as a run and follow its convergence up to the Pareto front.",
      tabs: {
        campaigns: "Campaigns",
        runs: "Runs",
        artifacts: "Artifacts",
      },
      breadcrumbRoot: "Campaigns",
      newCampaignCrumb: "New campaign",
      newCampaign: "New campaign",
      campaignsError: "The campaign registry could not be loaded.",
      campaignsErrorHint: "Check that the backend is running and retry.",
      runsError: "The runs could not be loaded.",
      empty: {
        title: "No campaigns published yet",
        body: "A campaign anchors a Domain Model, defines objectives and budget, and is stored versioned and immutable in the registry.",
      },
      runsEmpty:
        "No runs yet. Launch a campaign from the Campaigns tab to follow its progress here.",
      card: {
        recentlyPublished: "just published",
        launch: "Launch",
        launching: "Launching…",
        open: "Open",
        opening: "Opening…",
        deleteQuestion: "Delete every version?",
        deleting: "Deleting…",
        deleteAria: "Delete {name}",
      },
      runsTable: {
        colRun: "Run",
        colStatus: "Status",
        colModel: "Domain Model",
        colStrategy: "Strategy",
        colMode: "Mode",
        persisted: "on disk",
      },
      toasts: {
        validationFallback: "The campaign did not pass validation.",
        loadFailed: "Could not load {key} from the registry.",
        deleteFailed: "The campaign '{name}' could not be deleted.",
        deleted: "Campaign '{name}' deleted.",
        readyToLaunch: "Campaign {name}@{version} ready. Launch it from its card.",
      },
    },
    builder: {
      stages: {
        modelo: "Model",
        datos: "Data",
        aprendizaje: "Learning",
        mejora: "Improvement",
        aceptacion: "Acceptance",
        pareto: "Pareto & budget",
      },
      rail: {
        navLabel: "Campaign stages",
        step: "Stage {n}",
      },
      validation: {
        selectModel: "Select the campaign's anchor Domain Model.",
        modelNotFound: "Could not load '{ref}' from the registry.",
        datasetNeedsPath: "Dataset {n} needs a path relative to the workspace.",
        ensembleKMin: "ensemble_k must be at least 2 (or empty to inherit).",
        staircaseNeedsLevels: "The staircase plan needs init_level and verify_level.",
        multiStartMin: "Multi-start requires at least 1 start.",
        hvStallMin: "hv_stall_rounds must be at least 1.",
        hvRelTolMin: "hv_rel_tol must be greater than 0.",
        objectivesMin: "Enable at least one objective (QoI + direction).",
        extraConstraintNeedsQoi: "Every extra constraint requires a QoI.",
        boundsOrder: "The minimum of '{name}' cannot exceed the maximum.",
        boundsEnvelope: "Bounds of '{name}' outside the envelope [{min}, {max}].",
        budgetMin: "The minimum budget is 16 evaluations.",
      },
      publication: {
        eyebrow: "Publication",
        nameLabel: "Name",
        namePlaceholder: "my-campaign",
        versionLabel: "Version",
        noErrors: "No validation errors",
        conflictTitle: "Version conflict",
        conflictFallback: "That version already exists and is immutable.",
        conflictSuggestion: "Suggestion: bump the version to {version}.",
        publishedLabel: "Published {name}@{version}",
        launch: "Launch",
        publish: "Publish campaign",
        publishing: "Publishing…",
        publishedToast: "Campaign {name}@{version} published",
        prev: "← Previous",
        next: "Next →",
      },
      summary: {
        eyebrow: "Summary",
        anchorModel: "Anchor model",
        sources: "Sources",
        budget: "Budget",
        budgetEvals: "{n} evals",
        budgetEvalsTime: "{n} evals · {min} min",
        strategy: "Strategy",
        seed: "Seed",
      },
      modelo: {
        anchorEyebrow: "Anchor Domain Model",
        loadingRegistry: "Loading registry…",
        emptyRegistry:
          "There are no Domain Models in the registry. The campaign needs an anchor model: create one first.",
        selectPlaceholder: "Select a model…",
        createNew: "Create new model",
        loadingSpec: "Loading model spec…",
        thetaEyebrow: "Design variables (θ)",
        qoisEyebrow: "Quantities of interest (QoIs)",
        constraintsEyebrow: "Graded constraints",
        noConstraints: "The model declares no graded constraints.",
        ladderEyebrow: "Fidelity ladder",
      },
      datos: {
        banner:
          "Data sources only feed the surrogate's learning. The Domain Model's forward model always runs and is what generates the Pareto front — no source replaces it.",
        sourcesEyebrow: "Data sources",
        addDataset: "+ Add dataset",
        addPool: "+ Add pool",
        emptySources:
          "No sources: the surrogate learns only from the forward model's evaluations during the campaign. Adding datasets or pools speeds up the start of learning.",
        datasetN: "Dataset {n}",
        poolN: "Pool {n}",
        removeSourceAria: "Remove source",
        poolNote: "Candidate pool from the workspace. No extra configuration.",
        pathEyebrow: "Path (relative to the workspace)",
        pathPlaceholder: "data/measurements.csv",
        mappingTitle: "Column mapping (optional)",
        mappingHelp:
          "Dataset column for each spec variable. Empty = the column shares the spec's name.",
        mappingNeedsModel: "Select a Domain Model in stage 1 to map columns.",
        envelopeEyebrow: "Records outside the envelope",
        etiquetarHelp: "Records outside the model's envelope are kept, labelled.",
        excluirHelp: "Records outside the model's envelope are dropped from learning.",
      },
      aprendizaje: {
        inheritChip: "inherit",
        ensembleHint: "Empty = inherited from the Domain Model.",
        fidelityPlanEyebrow: "Fidelity plan",
        fixedLevelLabel: "Single level",
        inheritExpensive: "inherit (most expensive)",
        trainsHint: "trains the surrogate",
        verifiesHint: "verifies candidates",
        needsModelLadder: "Select a Domain Model in stage 1 to see its ladder.",
      },
      mejora: {
        strategyEyebrow: "Strategy",
        nsga2Subtitle: "Global multi-objective",
        gradientSubtitle: "Local, requires the core backend",
        chainedSubtitle: "Global → local refinement",
        customSubtitle: "Your own candidate-proposal script",
        phycoreNsga2Subtitle: "Phy family engine — deterministic NSGA-II, parity with Phy-HX",
        phycorePslSubtitle: "Neural Pareto-set search (research)",
        researchBadge: "research",
        pslNeedsTorch: "Install torch to enable PSL search",
        phycoreCostNote: "measured: ≈ 60.9 s vs ≈ 7.0 s of the current method on Phy-HX",
        multiStartEyebrow: "Multi-start",
        nStartsHint: "Independent starts of the local refinement.",
        custom: {
          contractTitle: "Contract",
          contractInputs:
            "Available inputs: bounds_lo/hi, theta_names, qoi_names, objectives, constraints, rng_seed, max_candidates.",
          contractOutputs:
            "Expected output: a dict with a single \"candidates\" key — a list of θ rows (one list of floats per candidate).",
          contractEngineNote:
            "The engine keeps the loop, the gates and the budget — your script only proposes candidates.",
          sandboxNote:
            "This code runs in an isolated backend subprocess; the frontend never executes it.",
          editorEyebrow: "propose_candidates(inputs) source",
        },
        quo: {
          trigger: "Draft with QUO",
          title: "Describe the strategy",
          placeholder:
            "e.g. Bias the search toward the cheapest θ region first, then widen the sampling once a feasible candidate is found.",
          generate: "Generate",
          generating: "Generating…",
          inertBadge: "Inert — agent proposal",
          provenance: "origin: {origin} · verification_status: {status}",
          codeLabel: "Proposed script (read-only)",
          apply: "Apply to editor",
          applyBlocked: "Fix the validation problems above before applying this draft.",
          applyNote: "Applying only loads the draft into the editor. You still review and publish it yourself.",
          discard: "Discard",
          emptyText: "Write a description first.",
        },
      },
      aceptacion: {
        gatesEyebrow: "Quality gates",
        gatesInheritedValue: "R² · coverage",
        gatesHelp:
          "The R² and coverage thresholds come from the anchor Domain Model. The campaign does not redefine them: if the surrogate does not reach them, candidates are not accepted.",
        convergenceEyebrow: "Convergence cutoff (optional)",
        convergenceHelp:
          "Stops before the budget when the hypervolume stalls; it never replaces it.",
        stallHint: "rounds without improvement",
        relTolHint: "minimum relative improvement",
        summaryConvergence:
          "The campaign accepts candidates when they pass the R² and coverage gates inherited from the Domain Model, and stops before exhausting the budget if the hypervolume improves less than {pct}% for {rounds} consecutive rounds.",
        summaryNoConvergence:
          "The campaign accepts candidates when they pass the R² and coverage gates inherited from the Domain Model; it runs until the configured budget is exhausted.",
      },
      pareto: {
        objectivesEyebrow: "Objectives (at least 1)",
        needsModelObjectives: "Select a Domain Model in stage 1 to pick objectives.",
        objectivesWarning: "Enable at least one objective to publish.",
        modelConstraintsEyebrow: "Model constraints",
        noConstraints: "The model declares no graded constraints.",
        applyAll: "Apply every model constraint",
        extraEyebrow: "Extra constraints",
        removeConstraintAria: "Remove constraint",
        addExtraConstraint: "+ Constraint on a QoI",
        qoiPlaceholder: "QoI…",
        boundsTitle: "Fine tuning — θ bounds",
        needsModelBounds: "Select a Domain Model in stage 1 to bound θ.",
        envelopeTag: "envelope [{min}, {max}]",
        boundsError: "Bounds must stay inside the envelope and in min ≤ max order.",
        budgetEyebrow: "Budget",
        nEvalsHint: "minimum 16 forward evaluations",
        wallClockHint: "minutes · optional, empty = no time cap",
        seedEyebrow: "Seed",
        seedHint: "Campaign reproducibility (default 71).",
      },
      bits: {
        inheritedPill: "inherited",
        overridePill: "override",
        resetAria: "Reset to the inherited value",
        ladderEmpty: "The model declares no fidelity ladder.",
        trains: "trains",
        verifies: "verifies",
      },
    },
    run: {
      fallbackTitle: "Design campaign",
      stop: "Stop",
      stopConfirmBody: "Clean stop at the end of the evaluation in progress",
      keepRunning: "Keep running",
      confirmStop: "Confirm stop",
      failedEyebrow: "Run failed",
      failedUnknown: "The run failed for an unknown reason.",
      doneNoResult:
        "The run finished but the backend returned no result. Check the run history.",
      connecting: "Connecting to the run…",
      rehydratedFromBundle:
        "Run reopened from its provenance bundle (disk = truth): results, tree and provenance persisted; no dataset or live progress.",
      progress: "{done}/{total} evaluations · {pct}%",
      phases: {
        init: "Preparing",
        lhs: "Initial sampling",
        gate: "Quality gate",
        remediation: "Gate remediation",
        round: "Round {round}",
        verification: "Independent verification",
        staircaseVerify: "High-fidelity verification",
        fallback: "Searching",
      },
      gatePassed: "Round {round} · ✓ gate passed",
      gateFailed: "Round {round} · ✗ gate not passed",
      sparkline: {
        hvTitle: "Hypervolume per round",
        frontTitle: "Front size per round",
        xAxis: "round",
        hvAxis: "hypervolume",
        hvHover: "round %{x}<br>hypervolume %{y:.5g}<extra></extra>",
        frontHover: "round %{x}<br>front: %{y} candidates<extra></extra>",
        note: "With 3 or more objectives the hypervolume is not reported; the number of candidates on the front per round is shown instead.",
      },
      cards: {
        convergenceEyebrow: "Convergence",
        converged: "✓ Converged",
        noConvergence: "The campaign finished without declaring convergence: {reason}",
        notDeclared: "The engine declared no convergence for this campaign.",
        truncatedByTime: "The run was truncated by the budget's time cap.",
        truncatedByUser: "The run was stopped cleanly at the user's request.",
        ladderEyebrow: "Fidelity ladder",
        ladderSummary:
          "Ladder {init} → {verify}: {cheap} cheap evaluations, cheap front of {front}, {verified} verified at {verify}.",
        ladderTruncated: "✗ Ladder truncated",
        sigmaEyebrow: "σ_cal origin",
        sigmaStaircase: "σ_cal calibrated with {n} pairs from the ladder itself.",
        sigmaRefPrefix: "σ_cal from the sub-artifact",
        sigmaRefStage: " (stage {stage})",
        sigmaNone: "No σ calibration for this campaign.",
        sigmaNoneReason: "No σ calibration for this campaign: {reason}",
        dataSourcesEyebrow: "Data sources",
        colType: "Type",
        colUsefulRows: "Useful rows",
        colOutsideEnvelope: "Outside envelope",
        colDropped: "Dropped",
        colFingerprint: "Fingerprint",
        surrogateEyebrow: "Surrogate artifact",
        surrogatePersisted: "Surrogate persisted.",
        surrogatePersistedBackend: "Surrogate persisted (backend {backend}).",
        surrogateNotPersisted: "Surrogate not persisted.",
        surrogateNotPersistedReason: "Surrogate not persisted: {reason}",
      },
    },
    tour: {
      launch: "Guided tour",
      stepOf: "Step {current} of {total}",
      next: "Next",
      finish: "Finish",
      skip: "Skip",
      back: "Back",
      inviteTitle: "First time here?",
      inviteBody:
        "Take the 9-step tour of how a campaign is built, trained and launched.",
      inviteStart: "Start the tour",
      inviteDismiss: "Not now",
      steps: {
        hero: {
          title: "What a design campaign is",
          body: "A campaign is anchored to one Domain Model: it inherits that model's design variables, quantities of interest and quality gates, then adds data sources, a search strategy and a budget on top. Publishing mints an immutable name@version, and launching it from its card starts the search for the Pareto front.",
        },
        modelo: {
          title: "The anchor model",
          body: "Every campaign starts by selecting its anchor Domain Model. Everything downstream — the θ envelope, the QoIs you can optimise, the constraints, the fidelity ladder and the acceptance gate — comes from that model. Change the anchor and the rest of the campaign re-derives from it.",
        },
        datos: {
          title: "Data sources feed learning, not the front",
          body: "Datasets and pools here only nourish the surrogate's training. The Pareto front is always produced by the anchor model's forward model — no data source ever replaces it. More data just gets the surrogate started faster.",
        },
        aprendizaje: {
          title: "Train cheap, verify expensive",
          body: "The fidelity ladder splits work by cost: the surrogate trains on the cheap level, and candidates worth trusting get re-checked at the expensive level. Leave the ensemble size and levels empty to inherit the anchor model's own ladder.",
        },
        mejora: {
          title: "Choosing a search strategy",
          body: "nsga2 explores the objective space globally and multiobjectively; a gradient strategy refines locally around a starting point and needs the physics core backend. Multi-start runs several independent local refinements and keeps the best.",
        },
        aceptacion: {
          title: "The gate is inherited",
          body: "R² and coverage thresholds come from the anchor Domain Model — the campaign cannot loosen them. A candidate is only accepted once the surrogate clears both. The optional convergence cutoff stops the run early, before the budget runs out, once the hypervolume stalls.",
        },
        pareto: {
          title: "Objectives, constraints and budget",
          body: "Pick at least one objective (a QoI plus a direction) and, optionally, tighten θ bounds inside the model's envelope. The budget sets a floor of 16 forward evaluations and an optional wall-clock cap; hv_stall_rounds and hv_rel_tol control how eagerly convergence cuts the run short.",
        },
        publicar: {
          title: "Publish immutable, launch from the card",
          body: "Publishing writes a versioned, immutable spec to the registry — it never launches anything by itself. Once published, go back to the campaign list and press Launch on its card to actually start a run.",
        },
        monitor: {
          title: "Watching a run converge",
          body: "The live monitor tracks each round: the quality gate, the hypervolume climbing round over round, and the front size. A run stops when it converges, exhausts its budget, or you stop it — whichever comes first.",
        },
      },
    },
  },
} as const;

/**
 * Widens the literal types produced by `as const` back to `string`, so a
 * translated dictionary must match `en`'s *shape* (every key, no extras) while
 * being free to carry different text. This is what makes a missing or
 * misspelled key in `es.ts` a compile error instead of a silent fallback.
 */
export type Widen<T> = T extends string
  ? string
  : { [K in keyof T]: Widen<T[K]> };

export type Dictionary = Widen<typeof en>;
