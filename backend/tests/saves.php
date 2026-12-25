<?php
require __DIR__ . '/support.php';
try {
    status(401, callApi('GET', 'account'), 'anonymous read');
    status(404, callApi('POST', 'guests', (object) []), 'no guests');
    status(404, callApi('POST', 'actions', (object) []), 'no gameplay API');
    status(
        403,
        callApi(
            'POST',
            'auth/login-link',
            ['email' => 'a@example.test'],
            [],
            ['HTTP_ORIGIN' => 'https://evil.test'],
        ),
        'origin',
    );
    status(400, callApi('GET', 'health', null, [], ['HTTP_HOST' => 'evil.test']), 'host');
    status(
        200,
        callApi('POST', 'auth/login-link', ['email' => 'a@example.test']),
        'neutral email request',
    );
    $a = account();
    $b = account();
    status(401, callApi('POST', 'auth/confirm', ['token' => $a['token']]), 'single-use link');
    $expired = bin2hex(random_bytes(32));
    $db->get()->insert('login_intents', [
        'token_hash' => $auth->hash($expired),
        'email' => 'expired@example.test',
        'expires_at' => time() - 1,
    ]);
    status(401, callApi('POST', 'auth/confirm', ['token' => $expired]), 'expired link');
    $db->get()->delete('login_intents', ['token_hash' => $auth->hash($expired)]);
    status(403, callApi('POST', 'towns', townBody(), $a, ['HTTP_X_CSRF_TOKEN' => 'wrong']), 'csrf');
    status(
        200,
        callApi('GET', 'account', null, $a, [
            'HTTP_AUTHORIZATION' => 'Basic ' . base64_encode('host:test'),
        ]),
        'hosting basic auth uses account cookie',
    );
    status(
        401,
        callApi(
            'GET',
            'account',
            null,
            [],
            ['HTTP_AUTHORIZATION' => 'Basic ' . base64_encode('host:test')],
        ),
        'basic auth alone grants no account',
    );
    $body = townBody();
    $town = status(200, callApi('POST', 'towns', $body, $a), 'attach');
    $id = $town['townId'];
    foreach (['admin-reset-', 'admin-restore-'] as $prefix) {
        $reserved = $prefix . str_repeat('a', 20);
        $badCreate = townBody('Reserved Upload');
        $badCreate['uploadId'] = $reserved;
        status(422, callApi('POST', 'towns', $badCreate, $a), 'reserved client create ID');
        $badSave = ['baseRevision' => 1, 'uploadId' => $reserved, 'profile' => profile()];
        status(422, callApi('PUT', 'towns/' . $id, $badSave, $a), 'reserved client save ID');
        status(
            422,
            callApi('PUT', 'towns/' . $id . '/resolve', $badSave, $a),
            'reserved client resolve ID',
        );
    }
    check(
        !isset(
            status(200, callApi('GET', 'towns/' . $id, null, $a), 'ordinary upload flags')[
                'adminReset'
            ],
        ),
        'rejected client IDs cannot mark an ordinary save as an admin reset',
    );
    $listed = status(200, callApi('GET', 'account', null, $a), 'owner town summaries')['towns'];
    check(
        count($listed) === 1 &&
            $listed[0]['summary'] === [
                'era' => 'frontier',
                'coins' => 25,
                'buildings' => 1,
                'honours' => null,
            ],
        'new device gets card details',
    );
    check(
        !isset($listed[0]['profile'], $listed[0]['records'], $listed[0]['powers']),
        'list omits full private saves',
    );
    check($town['revision'] === 1 && !$town['isPublic'], 'private first revision');
    check(
        status(200, callApi('POST', 'towns', $body, $a), 'lost attach response') === $town,
        'attachment retry stable',
    );
    status(404, callApi('GET', 'towns/' . $id, null, $b), 'ownership read');
    status(409, callApi('POST', 'towns', $body, $b), 'uuid is not ownership');
    // Every private route must scope the supplied UUID to the authenticated account.
    $foreignUpload = ['baseRevision' => 1, 'uploadId' => uuid(), 'profile' => profile(999)];
    foreach (
        [
            ['GET', 'towns/' . $id, null],
            ['PUT', 'towns/' . $id, $foreignUpload],
            ['PUT', 'towns/' . $id . '/resolve', $foreignUpload],
            ['GET', 'towns/' . $id . '/history', null],
            [
                'PATCH',
                'towns/' . $id . '/settings',
                ['baseRevision' => 1, 'name' => 'Stolen Town', 'isPublic' => true],
            ],
            ['DELETE', 'towns/' . $id, ['baseRevision' => 1, 'confirmation' => $body['name']]],
        ]
        as [$method, $path, $payload]
    ) {
        $denied = callApi($method, $path, $payload, $b);
        status(404, $denied, 'foreign town ' . $method . ' ' . $path);
        check(
            !isset($denied['data']['cloud'], $denied['data']['profile']),
            'no foreign snapshot in denial',
        );
        status(401, callApi($method, $path, $payload), 'anonymous town operation');
    }
    check(
        status(200, callApi('GET', 'towns/' . $id, null, $a), 'owner after denied operations') ===
            $town,
        'foreign requests leave town unchanged',
    );
    $forged = $foreignUpload + ['playerId' => $a['id']];
    status(
        422,
        callApi('PUT', 'towns/' . $id, $forged, $b),
        'client cannot choose authenticated user',
    );
    check(
        status(200, callApi('GET', 'account', null, $b), 'foreign account list')['towns'] === [],
        'account list hides other users towns',
    );

    status(
        409,
        callApi('POST', 'towns', townBody('DUSTWATER'), $a),
        'account case-insensitive name',
    );
    status(200, callApi('POST', 'towns', townBody('DUSTWATER'), $b), 'names not globally unique');
    $body2 = townBody('Red Mesa');
    $town2 = status(200, callApi('POST', 'towns', $body2, $a), 'second town');
    status(200, callApi('POST', 'towns', townBody('Copper Creek'), $a), 'third town');
    status(409, callApi('POST', 'towns', townBody('Fourth Town'), $a), 'three slots');
    $upload = ['baseRevision' => 1, 'uploadId' => uuid(), 'profile' => profile(900)];
    $saved = status(200, callApi('PUT', 'towns/' . $id, $upload, $a), 'save client progress');
    check($saved['profile']['town']['coins'] === 900, 'single player coins are not recalculated');
    $listed = status(200, callApi('GET', 'account', null, $a), 'summaries after save')['towns'];
    $card = array_values(array_filter($listed, fn($entry) => $entry['townId'] === $id))[0];
    check(
        $card['summary']['coins'] === 900 && $card['revision'] === 2,
        'summary follows latest saved revision',
    );
    check(
        status(200, callApi('PUT', 'towns/' . $id, $upload, $a), 'lost response') === $saved,
        'same upload gets same revision',
    );
    $upload['profile'] = profile(901);
    status(409, callApi('PUT', 'towns/' . $id, $upload, $a), 'changed upload fingerprint');
    $upload['uploadId'] = uuid();
    $conflict = status(409, callApi('PUT', 'towns/' . $id, $upload, $a), 'divergence');
    check($conflict['cloud']['revision'] === 2, 'conflict includes comparison');
    status(404, callApi('PUT', 'towns/' . $id, $upload, $b), 'ownership write');
    $upload['baseRevision'] = 2;
    $resolved = status(
        200,
        callApi('PUT', 'towns/' . $id . '/resolve', $upload, $a),
        'explicit resolution',
    );
    check($resolved['revision'] === 3, 'resolve increments');
    check(
        status(200, callApi('GET', 'towns/' . $town2['townId'], null, $a), 'other town')[
            'revision'
        ] === 1,
        'independent revisions',
    );
    for ($revision = 3; $revision < 10; $revision++) {
        $lastUpload = [
            'baseRevision' => $revision,
            'uploadId' => uuid(),
            'profile' => profile($revision),
        ];
        status(200, callApi('PUT', 'towns/' . $id, $lastUpload, $a), 'save history');
    }
    $history = status(200, callApi('GET', 'towns/' . $id . '/history', null, $a), 'history');
    check(count($history['revisions']) === 5, 'bounded five previous saves');
    status(404, callApi('GET', 'towns/' . $id . '/history', null, $b), 'history ownership');
    // Versioned journals are checked while holding the same account transaction as
    // revisions and upload receipts. Failures preserve both the authoritative town
    // and its history; older towns above retain their unverified migration baseline.
    $trackedAccount = account();
    $saveRules = json_decode(
        file_get_contents(dirname(__DIR__) . '/content/save-rules.json'),
        false,
        64,
        JSON_THROW_ON_ERROR,
    );
    $trackedProfile = $saveRules->defaultProfile;
    $trackedProfile->integrity = (object) [
        'version' => 1,
        'epoch' => uuid(),
        'baseSequence' => 0,
        'clientAt' => time() * 1000,
        'actions' => [],
    ];
    $trackedBody = townBody('Tracked Hollow');
    $trackedBody['profile'] = $trackedProfile;
    $tracked = status(
        200,
        callApi('POST', 'towns', $trackedBody, $trackedAccount),
        'tracked migration baseline',
    );
    check(
        $tracked['integrity']['status'] === 'baseline' &&
            is_string($tracked['integrity']['checkpoint']),
        'migration exposes trusted recovery checkpoint',
    );
    $trackedId = $tracked['townId'];
    $trackedCards = status(
        200,
        callApi('GET', 'account', null, $trackedAccount),
        'tracked summary',
    )['towns'];
    check(
        !isset($trackedCards[0]['integrity'], $trackedCards[0]['profile']),
        'card list does not carry compressed private recovery state',
    );
    $forgedProfile = json_decode(json_encode($trackedProfile));
    $forgedProfile->integrity = json_decode(json_encode($tracked['profile']['integrity']));
    $forgedProfile->town->coins = 50000;
    // Injected money is corrected, never kept: the server saves its own replayed values,
    // in a separate town so this file's revisions stay as they were.
    // Its own address keeps the shared 127.0.0.1 sign-in limit for the later suites.
    $injectedAccount = account([
        'REMOTE_ADDR' =>
            '127.' . random_int(1, 254) . '.' . random_int(1, 254) . '.' . random_int(1, 254),
    ]);
    $injectedBody = townBody('Injected Hollow');
    $injectedBody['profile'] = $trackedProfile;
    $injectedTown = status(
        200,
        callApi('POST', 'towns', $injectedBody, $injectedAccount),
        'second tracked baseline',
    );
    $injectedProfile = json_decode(json_encode($forgedProfile));
    $injectedProfile->integrity = json_decode(json_encode($injectedTown['profile']['integrity']));
    $injectedProfile->integrity->clientBuild = '1.1.0+0123456789ab';
    $injectedUpload = ['baseRevision' => 1, 'uploadId' => uuid(), 'profile' => $injectedProfile];
    $corrected = status(
        200,
        callApi('PUT', 'towns/' . $injectedTown['townId'], $injectedUpload, $injectedAccount),
        'tracked money injection',
    );
    check(
        $corrected['revision'] === 2 &&
            $corrected['profile']['town']['coins'] === 0 &&
            $corrected['correction']['findings'] === [
                ['kind' => 'value', 'field' => 'town.coins', 'server' => 0, 'client' => 50000],
            ],
        'tracked totals need replayed actions: the injection is corrected ' .
            json_encode($corrected['correction'] ?? null),
    );
    $event = $db
        ->get()
        ->fetchAssociative('SELECT * FROM town_sync_rejections WHERE town_id=?', [
            $injectedTown['townId'],
        ]);
    check(
        $event['outcome'] === 'corrected' &&
            (int) $event['favourable'] === 1 &&
            (int) $event['revision'] === 1 &&
            $event['client_build'] === '1.1.0+0123456789ab' &&
            $event['field'] === 'town.coins',
        'the correction is logged with its findings, build and review signal',
    );
    check(
        status(
            200,
            callApi('PUT', 'towns/' . $injectedTown['townId'], $injectedUpload, $injectedAccount),
            'corrected lost response retry',
        ) === $corrected,
        'a retried corrected upload gets the same correction to adopt',
    );
    $adopted = json_decode(json_encode($corrected['profile']));
    // The test client decodes replies as PHP arrays; the game reads these maps as objects.
    $adopted->records = (object) [];
    $adopted->continuousRecords = (object) [];
    $next = status(
        200,
        callApi(
            'PUT',
            'towns/' . $injectedTown['townId'],
            ['baseRevision' => 2, 'uploadId' => uuid(), 'profile' => $adopted],
            $injectedAccount,
        ),
        'adopted correction syncs',
    );
    check(
        $next['revision'] === 3 && !isset($next['correction']),
        'the next ordinary save clears the correction',
    );
    $forgedProfile->integrity->epoch = uuid();
    check(
        status(
            422,
            callApi(
                'PUT',
                'towns/' . $trackedId . '/resolve',
                ['baseRevision' => 1, 'uploadId' => uuid(), 'profile' => $forgedProfile],
                $trackedAccount,
            ),
            'resolve cannot baseline injected progress',
        )['code'] === 'save_integrity_mismatch',
        'resolve is not an epoch reset bypass',
    );
    $validProfile = json_decode(json_encode($trackedProfile));
    $validProfile->integrity = json_decode(json_encode($tracked['profile']['integrity']));
    $stamp = time() * 1000;
    $validProfile->town->buildings->well = 1;
    $validProfile->town->income->at = $stamp;
    $validProfile->integrity->actions = [
        (object) [
            'sequence' => 1,
            'id' => uuid(),
            'kind' => 'building-buy',
            'data' => (object) [
                'buildingId' => 'well',
                'expectedStage' => 0,
                'at' => $stamp,
                'shopStock' => [],
                'shopVisit' => 0,
            ],
        ],
    ];
    $validUpload = ['baseRevision' => 1, 'uploadId' => uuid(), 'profile' => $validProfile];
    $trackedSaved = status(
        200,
        callApi('PUT', 'towns/' . $trackedId, $validUpload, $trackedAccount),
        'tracked server calculated free purchase',
    );
    check(
        $trackedSaved['revision'] === 2 &&
            $trackedSaved['integrity']['ackSequence'] === 1 &&
            $trackedSaved['profile']['town']['coins'] === 0,
        'tracked save atomically advances revision and receipt',
    );
    check(
        status(
            200,
            callApi('PUT', 'towns/' . $trackedId, $validUpload, $trackedAccount),
            'tracked lost response retry',
        ) === $trackedSaved,
        'same tracked upload retries without granting twice',
    );
    $restoreProfile = json_decode(json_encode($trackedProfile));
    $restoreProfile->integrity = json_decode(json_encode($tracked['profile']['integrity']));
    $restored = status(
        200,
        callApi(
            'PUT',
            'towns/' . $trackedId . '/resolve',
            ['baseRevision' => 2, 'uploadId' => uuid(), 'profile' => $restoreProfile],
            $trackedAccount,
        ),
        'signed checkpoint backup restoration',
    );
    check(
        $restored['revision'] === 3 && $restored['profile']['town']['buildings']['well'] === 0,
        'verified backup replaces progress without merging or adding rewards',
    );
    // A long offline journal may exceed the snapshot limit. It is replayed and pruned
    // in one upload, rather than imposing a puzzle/move allowance on normal players.
    $batch = json_decode(json_encode($restoreProfile));
    $batch->integrity->checkpoint = $restored['integrity']['checkpoint'];
    $batch->integrity->actions = [];
    for ($run = 1; $run <= 8000; $run++) {
        $batch->integrity->actions[] = (object) [
            'sequence' => $run,
            'id' => uuid(),
            'kind' => 'run-start',
            'data' => (object) ['runId' => $run, 'mode' => 'normal', 'levelId' => 1],
        ];
    }
    $batch->issuedRun = 8000;
    check(
        strlen(json_encode($batch)) > 1048576 &&
            strlen(json_encode($batch)) < App\SaveService::MAX_UPLOAD_BYTES,
        'large canonical receipt batch exceeds snapshot bound but fits upload envelope',
    );
    $injectedBatch = json_decode(json_encode($batch));
    $injectedBatch->town->coins = 1;
    // Checked against the cloud save directly, so the town keeps its revisions below.
    $batchCloud = json_decode(
        json_encode(
            status(200, callApi('GET', 'towns/' . $trackedId, null, $trackedAccount), 'batch base')[
                'profile'
            ],
        ),
    );
    $batchCheck = new App\SaveIntegrity();
    $batchCorrected = $batchCheck->reconcile(
        $injectedBatch,
        $batchCloud,
        (int) floor(microtime(true) * 1000),
        $trackedId,
    );
    check(
        $batchCorrected->town->coins === 0 &&
            $batchCorrected->issuedRun === 8000 &&
            array_column($batchCheck->findings(), 'field') === ['town.coins'],
        'large valid journal cannot conceal an injected balance',
    );
    $batchUpload = ['baseRevision' => 3, 'uploadId' => uuid(), 'profile' => $batch];
    $batchSaved = status(
        200,
        callApi('PUT', 'towns/' . $trackedId, $batchUpload, $trackedAccount),
        'large offline receipt batch',
    );
    check(
        $batchSaved['revision'] === 4 &&
            $batchSaved['integrity']['ackSequence'] === 8000 &&
            $batchSaved['profile']['issuedRun'] === 8000 &&
            $batchSaved['profile']['integrity']['actions'] === [],
        'large journal prunes acknowledged actions and retains small authoritative snapshot',
    );
    check(
        strlen(json_encode($batchSaved['profile'])) < 1048576,
        'post replay cloud profile stays below existing snapshot limit',
    );
    check(
        status(
            200,
            callApi('PUT', 'towns/' . $trackedId, $batchUpload, $trackedAccount),
            'large journal lost response retry',
        ) === $batchSaved,
        'large journal retries keep one receipt and revision',
    );
    $bad = profile();
    $bad->schemaVersion = 99;
    $unsupported = status(
        422,
        callApi(
            'PUT',
            'towns/' . $id,
            ['baseRevision' => 10, 'uploadId' => uuid(), 'profile' => $bad],
            $a,
        ),
        'future schema preserved',
    );
    // The accepted list and the error payload both come from the exported save rules.
    check(
        $unsupported['code'] === 'save_format_unsupported' &&
            $unsupported['supportedSchemaVersions'] === $saveRules->supportedSchemaVersions &&
            in_array($saveRules->profileSchemaVersion, $saveRules->supportedSchemaVersions, true),
        'unsupported schema reports every accepted save format',
    );
    $bad = profile();
    $bad->extra = str_repeat('x', 1048576);
    status(
        413,
        callApi(
            'PUT',
            'towns/' . $id,
            ['baseRevision' => 10, 'uploadId' => uuid(), 'profile' => $bad],
            $a,
        ),
        'size bound',
    );
    $settings = ['baseRevision' => 10, 'name' => 'Dustwater', 'isPublic' => true];
    $published = status(
        200,
        callApi('PATCH', 'towns/' . $id . '/settings', $settings, $a),
        'publish',
    );
    $publicId = $published['publicId'];
    check($published['revision'] === 10, 'metadata leaves gameplay revision unchanged');
    check(
        count(
            status(
                200,
                callApi('GET', 'towns/' . $id . '/history', null, $a),
                'history after metadata',
            )['revisions'],
        ) === 5,
        'metadata does not archive gameplay',
    );
    $publicSave = status(200, callApi('GET', 'villages/' . $publicId, null, $b), 'visit');
    status(200, callApi('GET', 'villages/' . $publicId), 'share link needs no account');
    status(401, callApi('GET', 'villages?page=1'), 'browsing needs an account');
    check(
        !isset(
            $publicSave['profile'],
            $publicSave['playerId'],
            $publicSave['revision'],
            $publicSave['email'],
        ),
        'private fields absent',
    );
    check(!isset($publicSave['appearance']['coins']), 'wallet private');
    $settings = ['baseRevision' => 10, 'name' => 'New Austin', 'isPublic' => true];
    $renamed = status(200, callApi('PATCH', 'towns/' . $id . '/settings', $settings, $a), 'rename');
    check($renamed['publicId'] === $publicId, 'stable share id');
    check(
        status(200, callApi('PUT', 'towns/' . $id, $lastUpload, $a), 'retry receipt after rename')[
            'revision'
        ] === 10,
        'metadata preserves upload receipt',
    );
    status(
        200,
        callApi(
            'PATCH',
            'towns/' . $town2['townId'] . '/settings',
            ['baseRevision' => 1, 'name' => 'Other Details', 'isPublic' => false],
            $a,
        ),
        'other device changes metadata',
    );
    check(
        status(
            200,
            callApi(
                'PUT',
                'towns/' . $town2['townId'],
                ['baseRevision' => 1, 'uploadId' => uuid(), 'profile' => profile(777)],
                $a,
            ),
            'offline progress after metadata',
        )['profile']['town']['coins'] === 777,
        'metadata does not conflict with offline progress',
    );
    // Two devices with the same town open: one makes it private, the other renames it from
    // its older copy. Sending only the changed detail keeps the first choice, both ways.
    $detail = fn(array $change) => callApi(
        'PATCH',
        'towns/' . $id . '/settings',
        ['baseRevision' => 10] + $change,
        $a,
    );
    status(422, $detail([]), 'settings need a change');
    status(422, $detail(['isPublic' => null]), 'sharing is a yes or a no');
    status(200, $detail(['isPublic' => false]), 'make private');
    $renamed = status(200, $detail(['name' => 'Quiet Austin']), 'rename from an older copy');
    check(!$renamed['isPublic'], 'a rename leaves a private town private');
    status(
        404,
        callApi('GET', 'villages/' . $publicId, null, $b),
        'renamed private town is hidden',
    );
    $shared = status(200, $detail(['isPublic' => true]), 'share again');
    check($shared['name'] === 'Quiet Austin', 'sharing keeps the newer name');
    status(200, $detail(['name' => 'New Austin']), 'restore the name');
    // Share-link visits: saloon collection remains independent of live visitor presence.
    $shared = status(
        200,
        callApi(
            'PATCH',
            'towns/' . $town2['townId'] . '/settings',
            ['baseRevision' => 2, 'name' => 'Other Details', 'isPublic' => true],
            $a,
        ),
        'publish second town',
    )['publicId'];
    $sharedVisit = status(200, callApi('GET', 'villages/' . $shared), 'anonymous visit');
    check(
        $sharedVisit['saloonReadyAt'] === 0 &&
            !isset($sharedVisit['guest'], $sharedVisit['visits']),
        'visit shows only saloon readiness',
    );
    check(
        status(
            409,
            callApi('POST', 'villages/' . $shared . '/saloon', (object) []),
            'no saloon to collect',
        )['code'] === 'no_saloon',
        'saloon must be built',
    );
    $saloon = profile(40);
    $saloon->town->buildings->saloon = 1;
    $saloon->records = (object) [
        '1' => (object) [
            'stars' => 3,
            'score' => 4000,
            'bestTimeMs' => 1200,
            'private' => 'hidden',
        ],
    ];
    status(
        200,
        callApi(
            'PUT',
            'towns/' . $town2['townId'],
            ['baseRevision' => 2, 'uploadId' => uuid(), 'profile' => $saloon],
            $a,
        ),
        'build saloon',
    );
    // An open visit polls for the owner's progress: the same public view, never a new guest.
    $live = status(200, callApi('GET', 'villages/' . $shared . '/latest'), 'anonymous poll');
    check(
        $live['appearance']['buildings']['saloon'] === 1 &&
            $live['saloonReadyAt'] === 0 &&
            array_keys($live) === array_keys($sharedVisit),
        'a watching visitor sees the owner\'s latest save',
    );
    // A visit shows the owner's mine level and a level-5 landmark as it is, not capped at 3.
    check(
        $sharedVisit['appearance']['mineLevel'] === 1 &&
            $sharedVisit['appearance']['levelRecords'] === [],
        'a new town has no awards and unlocks level 1',
    );
    check(
        $live['appearance']['mineLevel'] === 2 &&
            $live['appearance']['levelRecords'] === [1 => ['stars' => 3]],
        'poll publishes only completed level stars from the latest owner save',
    );
    // Existing shares gain awards immediately without requiring another owner save.
    $legacy = $live;
    unset($legacy['appearance']['levelRecords'], $legacy['saloonReadyAt']);
    $db->get()->update('towns', ['appearance' => json_encode($legacy)], ['id' => $town2['townId']]);
    foreach (['', '/latest'] as $suffix) {
        $upgraded = status(
            200,
            callApi('GET', 'villages/' . $shared . $suffix),
            'legacy shared collection',
        );
        check(
            $upgraded['appearance']['levelRecords'] === [1 => ['stars' => 3]] &&
                !isset($upgraded['profile']),
            'legacy view projects only public awards',
        );
    }

    // Shares saved before the space-helmet rotation gain the run count on read.
    $legacy = $live;
    unset($legacy['appearance']['completedRuns'], $legacy['saloonReadyAt']);
    $db->get()->update('towns', ['appearance' => json_encode($legacy)], ['id' => $town2['townId']]);
    $upgraded = status(200, callApi('GET', 'villages/' . $shared . '/latest'), 'legacy runs');
    check(
        is_int($upgraded['appearance']['completedRuns'] ?? null) &&
            $upgraded['appearance']['completedRuns'] === $live['appearance']['completedRuns'],
        'legacy view projects the completed run count',
    );

    $progress = profile();
    $progress->town->completedRuns = 7;
    $runs = json_decode($public->projection($progress, 'Progress', '0'), true)['appearance'];
    check($runs['completedRuns'] === 7, 'visit shares the completed run count');
    foreach ([-3, '7', 1.5, null] as $invalid) {
        $progress->town->completedRuns = $invalid;
        $runs = json_decode($public->projection($progress, 'Progress', '0'), true)['appearance'];
        check($runs['completedRuns'] === 0, 'an invalid run count is shared as zero');
    }
    $progress = profile();
    $progress->town->buildings->saloon = 5;
    $progress->town->buildingEraLevels->saloon = 9;
    $progress->records = (object) [
        '1' => (object) ['stars' => 3],
        '2' => (object) ['stars' => 1],
        '4' => (object) ['stars' => 2],
    ];
    $view = json_decode($public->projection($progress, 'Progress', '0'), true)['appearance'];
    // An older save's fifth saloon stage shows as its finished third.
    check(
        $view['mineLevel'] === 3 &&
            $view['buildings']['saloon'] === 3 &&
            $view['buildingEraLevels']['saloon'] === 3,
        'visit shows the next mine level and true building levels',
    );
    check(
        $view['levelRecords'] === [1 => ['stars' => 3], 2 => ['stars' => 1], 4 => ['stars' => 2]],
        'public collection retains every completion including a gap',
    );
    $progress->records = (object) [
        '0' => (object) ['stars' => 3],
        '999999' => (object) ['stars' => 3],
        'bad' => (object) ['stars' => 3],
        '1' => (object) ['stars' => 4],
        '2' => (object) ['stars' => 0],
        '3' => (object) ['stars' => '2'],
        '4' => (object) ['stars' => 2, 'score' => 100, 'secret' => 'private'],
    ];
    $awards = json_decode($public->projection($progress, 'Progress', '0'), true)['appearance'][
        'levelRecords'
    ];
    check(
        $awards === [4 => ['stars' => 2]],
        'awards omit unknown levels, invalid stars and private record fields',
    );
    // Shared-town art follows the generated client catalog, including cozy and later eras.
    foreach (
        [
            'canopy' => ['teaHouse', 'blossomAtelier', 'orchardCottages'],
            'riverlight' => [
                'teaHouse',
                'blossomAtelier',
                'orchardCottages',
                'glassworks',
                'springsRetreat',
                'riverlightPavilion',
            ],
            'skysail' => ['skyHarbour', 'cloudOrchard', 'windsongLofts'],
            'stargazer' => ['greatTelescope', 'dewlightGardens', 'starlightTerraces'],
            'moonward' => ['spaceElevator', 'moonpost', 'missionHomesteads'],
            // Visitors see New Hollow too: Moon buildings travel in the shared projection.
            'twin-hollows' => [
                'homecomingHall',
                'ribbonLanding',
                'settlerDomes',
                'willowkinDome',
                'saucerPad',
            ],
        ]
        as $era => $buildings
    ) {
        $cozy = profile(99999);
        $cozy->town->era = $era;
        foreach ($buildings as $building) {
            $cozy->town->buildings->$building = 8;
            $cozy->town->buildingEras->$building = $era;
            $cozy->town->buildingEraLevels->$building = 8;
        }
        $cozy->town->buildings->saloon = 3;
        $cozy->town->buildingEras->saloon = 'tomorrow';
        $projection = json_decode($public->projection($cozy, 'Garden Friends', 'cozy-view'), true);
        check(
            $projection['era'] === $era && $projection['appearance']['era'] === $era,
            'shared town retains ' . $era . ' identity',
        );
        foreach ($buildings as $building) {
            check(
                $projection['appearance']['buildings'][$building] === 3,
                'shared ' . $era . ' keeps ' . $building . ' service level',
            );
            check(
                $projection['appearance']['buildingEras'][$building] === $era &&
                    $projection['appearance']['buildingEraLevels'][$building] === 3,
                'shared ' . $era . ' keeps ' . $building . ' modernization',
            );
        }
        check(
            $projection['appearance']['buildings']['saloon'] === 3 &&
                $projection['appearance']['buildingEras']['saloon'] === 'tomorrow',
            'shared ' . $era . ' preserves unfinished older-era landmarks',
        );
        check(
            !isset($projection['appearance']['coins']),
            'shared ' . $era . ' keeps wallet private',
        );
    }
    $cozy->town->era = 'unknown-garden-era';
    $cozy->town->buildingEras->teaHouse = 'unknown-garden-era';
    $fallback = json_decode($public->projection($cozy, 'Garden Friends', 'cozy-view'), true);
    check(
        $fallback['era'] === 'frontier' &&
            $fallback['appearance']['buildingEras']['teaHouse'] === 'frontier',
        'unsupported shared eras retain the catalog fallback',
    );
    status(
        422,
        callApi('POST', 'villages/' . $shared . '/saloon', ['coins' => 999]),
        'visitors cannot name an amount',
    );
    $tap = status(
        200,
        callApi('POST', 'villages/' . $shared . '/saloon', (object) []),
        'anonymous saloon tap',
    );
    check($tap['readyAt'] > time(), 'saloon rests after a tap');
    $rest = status(
        409,
        callApi('POST', 'villages/' . $shared . '/saloon', (object) [], $b),
        'second visitor within the hour',
    );
    check(
        $rest['code'] === 'saloon_resting' && $rest['readyAt'] === $tap['readyAt'],
        'one saloon tap per town per hour',
    );
    check(
        status(200, callApi('GET', 'villages/' . $shared), 'visit after tap')['saloonReadyAt'] ===
            $tap['readyAt'],
        'visitors see when the saloon reopens',
    );
    check(
        status(200, callApi('GET', 'villages/' . $shared . '/latest'), 'poll after tap')[
            'saloonReadyAt'
        ] === $tap['readyAt'],
        'a watching visitor sees another visitor collect',
    );
    $visits = function () use ($a, $town2) {
        foreach (status(200, callApi('GET', 'account', null, $a), 'owner visits')['towns'] as $t) {
            if ($t['townId'] === $town2['townId']) {
                return ['saloonAt' => $t['saloonCollectedAt'], 'guest' => $t['guest']];
            }
        }
    };
    status(200, callApi('GET', 'villages/' . $shared, null, $a), 'owner visits own town');
    check(
        $visits() === ['saloonAt' => ($tap['readyAt'] - 3600) * 1000, 'guest' => null],
        'owner receives the tap but is not their own guest',
    );
    status(200, callApi('GET', 'villages/' . $shared, null, $b), 'signed-in visit');
    check($visits()['guest'] === null, 'opening a public view does not queue an ordinary VIP');
    status(
        200,
        callApi('GET', 'villages/' . $shared . '/latest', null, $b),
        'signed-in visitor keeps watching',
    );
    check($visits()['guest'] === null, 'polling never queues an ordinary VIP');
    foreach (
        [
            'Silver-Creek' => 'SilverCreek',
            'O’Hara  Town' => 'OHara Town',
            'Élan Vital' => 'Élan Vital',
            'www example' => null,
            'visit example.com' => null,
            'a@b.fr' => null,
            'http town' => null,
            'merde town' => null,
            'a-b' => null,
            '--' => null,
        ]
        as $raw => $clean
    ) {
        check($public->guestName($raw) === $clean, 'guest name sanitised: ' . $raw);
    }
    foreach (['fuck town', 'p u t a i n', 'M3RDE', 'ＦＵＣＫ'] as $badName) {
        status(
            422,
            callApi(
                'PATCH',
                'towns/' . $id . '/settings',
                ['baseRevision' => 10, 'name' => $badName, 'isPublic' => true],
                $a,
            ),
            'public moderation',
        );
    }
    $private = status(
        200,
        callApi(
            'PATCH',
            'towns/' . $id . '/settings',
            ['baseRevision' => 10, 'name' => 'merde town', 'isPublic' => false],
            $a,
        ),
        'private name playable',
    );
    status(404, callApi('GET', 'villages/' . $publicId, null, $b), 'unpublish');
    status(404, callApi('GET', 'villages/' . $publicId . '/latest', null, $b), 'unpublished poll');
    status(404, callApi('GET', 'villages/' . $publicId), 'unpublished share link');
    $republished = status(
        200,
        callApi(
            'PATCH',
            'towns/' . $id . '/settings',
            ['baseRevision' => 10, 'name' => 'Dustwater', 'isPublic' => true],
            $a,
        ),
        'republish',
    );
    check($republished['publicId'] === $publicId, 'public id survives visibility change');
    status(
        422,
        callApi('DELETE', 'towns/' . $id, ['baseRevision' => 10, 'confirmation' => 'wrong'], $a),
        'destructive confirmation',
    );
    status(
        200,
        callApi(
            'DELETE',
            'towns/' . $id,
            ['baseRevision' => 10, 'confirmation' => 'Dustwater'],
            $a,
        ),
        'delete town',
    );
    status(404, callApi('GET', 'towns/' . $id, null, $a), 'deleted private');
    status(404, callApi('GET', 'villages/' . $publicId, null, $b), 'deleted public');
    status(409, callApi('POST', 'towns', $body, $a), 'no resurrection');
    status(200, callApi('POST', 'towns', townBody('Fourth Town'), $a), 'freed slot');
    $token = bin2hex(random_bytes(32));
    $db->get()->insert('login_intents', [
        'token_hash' => $auth->hash($token),
        'email' => 'native-' . bin2hex(random_bytes(4)) . '@example.test',
        'expires_at' => time() + 900,
    ]);
    $native = status(
        200,
        callApi(
            'POST',
            'auth/confirm',
            ['token' => $token, 'native' => true],
            [],
            ['HTTP_ORIGIN' => 'capacitor://localhost'],
        ),
        'native sign in',
    );
    $accounts[] = $native['account']['id'];
    check(strlen($native['token']) === 64, 'native bearer issued');
    status(
        200,
        callApi(
            'GET',
            'account',
            null,
            [],
            [
                'HTTP_ORIGIN' => 'capacitor://localhost',
                'HTTP_AUTHORIZATION' => 'Bearer ' . $native['token'],
            ],
        ),
        'native API',
    );
    status(
        403,
        callApi(
            'GET',
            'account',
            null,
            [],
            [
                'HTTP_ORIGIN' => 'https://evil.test',
                'HTTP_AUTHORIZATION' => 'Bearer ' . $native['token'],
            ],
        ),
        'native origin allowlist',
    );
    $flows = json_decode(
        file_get_contents(__DIR__ . '/fixtures/integrity-flows.json'),
        false,
        64,
        JSON_THROW_ON_ERROR,
    )->fixtures;
    require __DIR__ . '/fixtures/museum-replay.php';
    $levelCount = json_decode(file_get_contents(__DIR__ . '/../content/save-rules.json'))
        ->levelCount;
    $replay = museumReplay($flows[0], $levelCount);
    $miner = account();
    $body = townBody('Museum Hollow');
    $body['profile'] = $replay->before;
    $path =
        'towns/' .
        status(200, callApi('POST', 'towns', $body, $miner), 'museum baseline')['townId'];
    $replayUpload = ['baseRevision' => 1, 'uploadId' => uuid(), 'profile' => $replay->after];
    $paid = status(200, callApi('PUT', $path, $replayUpload, $miner), 'post-campaign replay');
    check(
        !isset($paid['correction']) &&
            $paid['profile']['town']['projects']['museum']['wins'] === 1 &&
            $paid['profile']['town']['completedRuns'] === $levelCount + 1 &&
            $paid['profile']['town']['coins'] === $replay->after->town->coins &&
            status(200, callApi('PUT', $path, $replayUpload, $miner), 'retry replay') === $paid,
        'museum replay syncs once without correction, including a lost response',
    );
    $loaded = status(200, callApi('GET', $path, null, $miner), 'reload replay');
    check($loaded['profile'] === $paid['profile'], 'the next device gets the paid replay');

    // The API reply decodes to arrays: give the save's maps back their object shape.
    $upload = function (array $profile): object {
        $profile = json_decode(json_encode($profile), false, 64, JSON_THROW_ON_ERROR);
        foreach (['records', 'continuousRecords'] as $map) {
            $profile->$map = (object) $profile->$map;
        }
        return $profile;
    };
    $finish = $upload($loaded['profile']);
    $finish->town->buildings->museum = 1;
    unset($finish->town->projects->museum);
    $construction = array_values(
        array_filter($flows, fn($flow) => $flow->name === 'finish ready normal construction'),
    )[0];
    $action = $construction->after->integrity->actions[0];
    $action->data->buildingId = 'museum';
    $action->data->expectedStage = 1;
    $action->sequence = $finish->integrity->baseSequence + 1;
    $finish->integrity->actions = [$action];
    $built = status(
        200,
        callApi(
            'PUT',
            $path,
            [
                'baseRevision' => $loaded['revision'],
                'uploadId' => uuid(),
                'profile' => $finish,
            ],
            $miner,
        ),
        'finish the museum after sync',
    );
    check(
        !isset($built['correction']) && $built['profile']['town']['buildings']['museum'] === 1,
        'the synced replay makes the museum ready to open ' .
            json_encode($built['correction'] ?? null),
    );

    // A town that owns a monument and commissions restores from its cloud history and
    // keeps a preserved save on conflict ("Keep preserved save"), then syncs as usual.
    $landmarked = account(['REMOTE_ADDR' => '127.0.0.31']);
    foreach (
        [
            'optional landmark monument: construction and upgrades',
            'every commission sponsored, the Willowkin Glade opened from the Moon',
        ]
        as $flowIndex => $flowName
    ) {
        $flow = array_values(array_filter($flows, fn($f) => $f->name === $flowName))[0];
        $areasOf = fn(array $view) => [
            $view['profile']['town']['personalisation']['areas'],
            $view['profile']['town']['personalisation']['areaLevels'],
        ];
        $body = townBody('Monument Hollow ' . ['A', 'B'][$flowIndex]);
        $body['profile'] = $flow->before;
        $townId = status(
            200,
            callApi('POST', 'towns', $body, $landmarked),
            $flowName . ': baseline',
        )['townId'];
        $owned = status(
            200,
            callApi(
                'PUT',
                'towns/' . $townId,
                ['baseRevision' => 1, 'uploadId' => uuid(), 'profile' => $flow->after],
                $landmarked,
            ),
            $flowName . ': landmarks bought',
        );
        check($areasOf($owned)[0] !== [], $flowName . ': the cloud save owns landmarks');
        // Another device moves the cloud save on by one puzzle start.
        $ahead = $upload($owned['profile']);
        $sequence = $owned['integrity']['ackSequence'];
        $ahead->issuedRun++;
        $ahead->integrity->actions = [
            (object) [
                'sequence' => $sequence + 1,
                'id' => uuid(),
                'kind' => 'run-start',
                'data' => (object) [
                    'runId' => $ahead->issuedRun,
                    'mode' => 'normal',
                    'levelId' => 1,
                    'at' => time() * 1000,
                ],
            ],
        ];
        $cloud = status(
            200,
            callApi(
                'PUT',
                'towns/' . $townId,
                ['baseRevision' => 2, 'uploadId' => uuid(), 'profile' => $ahead],
                $landmarked,
            ),
            $flowName . ': another device plays on',
        );
        check(
            $cloud['integrity']['ackSequence'] === $sequence + 1,
            $flowName . ': the cloud save moves past the landmark purchase',
        );
        $older = array_values(
            array_filter(
                status(
                    200,
                    callApi('GET', 'towns/' . $townId . '/history', null, $landmarked),
                    $flowName . ': history',
                )['revisions'],
                fn($entry) => $entry['revision'] === 2,
            ),
        )[0]['profile'];
        $restored = status(
            200,
            callApi(
                'PUT',
                'towns/' . $townId . '/resolve',
                ['baseRevision' => 3, 'uploadId' => uuid(), 'profile' => $upload($older)],
                $landmarked,
            ),
            $flowName . ': cloud history restore',
        );
        check(
            $areasOf($restored) === $areasOf($owned) &&
                $restored['integrity']['ackSequence'] === $sequence,
            $flowName . ': the restored save keeps its landmarks',
        );
        // The first device kept its pre-restore copy, at the newer cloud sequence.
        $kept = status(
            200,
            callApi(
                'PUT',
                'towns/' . $townId . '/resolve',
                [
                    'baseRevision' => 4,
                    'uploadId' => uuid(),
                    'profile' => $upload($cloud['profile']),
                ],
                $landmarked,
            ),
            $flowName . ': keep preserved save',
        );
        check(
            $areasOf($kept) === $areasOf($owned),
            $flowName . ': conflict recovery keeps the landmarks',
        );
        $synced = status(
            200,
            callApi(
                'PUT',
                'towns/' . $townId,
                ['baseRevision' => 5, 'uploadId' => uuid(), 'profile' => $upload($kept['profile'])],
                $landmarked,
            ),
            $flowName . ': normal sync afterwards',
        );
        check(
            $synced['revision'] === 6 &&
                $areasOf($synced) === $areasOf($owned) &&
                $synced['integrity']['status'] === 'tracked' &&
                (int) $db
                    ->get()
                    ->fetchOne('SELECT COUNT(*) FROM town_sync_rejections WHERE town_id=?', [
                        $townId,
                    ]) === 0,
            $flowName . ': no step of the restore or the next sync is corrected or refused',
        );
        // A save from before the journal has none: the answer brings the one its receipt names.
        $unsealed = $upload($older);
        unset($unsealed->integrity);
        $sealed = status(
            200,
            callApi(
                'PUT',
                'towns/' . $townId . '/resolve',
                ['baseRevision' => 6, 'uploadId' => uuid(), 'profile' => $unsealed],
                $landmarked,
            ),
            $flowName . ': restore of a save without a journal',
        );
        $journal = $sealed['profile']['integrity'];
        check(
            $journal['epoch'] === $sealed['integrity']['epoch'] &&
                $journal['baseSequence'] === $sealed['integrity']['ackSequence'] &&
                $journal['actions'] === [],
            $flowName . ': the restored save carries the journal of its receipt',
        );
    }
    // A save from before the game moved to schema 5 stays restorable from cloud history
    // once the town has synced under schema 5; an unknown older-schema save does not.
    $upgraded = account(['REMOTE_ADDR' => '127.0.0.32']);
    $schemaFour = json_decode(json_encode($trackedProfile));
    $schemaFour->schemaVersion = 4;
    $schemaFour->integrity->epoch = uuid();
    $upgradedBody = townBody('Upgraded Gulch');
    $upgradedBody['profile'] = $schemaFour;
    $first = status(200, callApi('POST', 'towns', $upgradedBody, $upgraded), 'schema 4 town');
    $upgradedId = $first['townId'];
    check($first['profile']['schemaVersion'] === 4, 'the town starts on schema 4');
    $next = $upload($first['profile']);
    $next->schemaVersion = 5;
    $fifth = status(
        200,
        callApi(
            'PUT',
            'towns/' . $upgradedId,
            ['baseRevision' => 1, 'uploadId' => uuid(), 'profile' => $next],
            $upgraded,
        ),
        'schema 5 sync',
    );
    check($fifth['profile']['schemaVersion'] === 5, 'the town now saves under schema 5');
    $preUpgrade = status(
        200,
        callApi('GET', 'towns/' . $upgradedId . '/history', null, $upgraded),
        'pre-upgrade history',
    )['revisions'][0];
    check(
        $preUpgrade['revision'] === 1 && $preUpgrade['profile']['schemaVersion'] === 4,
        'cloud history keeps the schema 4 save',
    );
    $unknown = $upload($preUpgrade['profile']);
    unset($unknown->integrity->checkpoint);
    $unknown->builderHammers = $unknown->builderHammers + 1;
    check(
        status(
            422,
            callApi(
                'PUT',
                'towns/' . $upgradedId . '/resolve',
                ['baseRevision' => 2, 'uploadId' => uuid(), 'profile' => $unknown],
                $upgraded,
            ),
            'unverified schema 4 restore',
        )['code'] === 'save_rules_unsupported',
        'a schema 4 restore that matches no stored save is refused',
    );
    check(
        status(
            422,
            callApi(
                'PUT',
                'towns/' . $upgradedId,
                [
                    'baseRevision' => 2,
                    'uploadId' => uuid(),
                    'profile' => $upload($preUpgrade['profile']),
                ],
                $upgraded,
            ),
            'schema 4 ordinary sync',
        )['code'] === 'save_rules_unsupported',
        'an ordinary schema 4 sync still cannot overwrite a schema 5 town',
    );
    $restoredFour = status(
        200,
        callApi(
            'PUT',
            'towns/' . $upgradedId . '/resolve',
            [
                'baseRevision' => 2,
                'uploadId' => uuid(),
                'profile' => $upload($preUpgrade['profile']),
            ],
            $upgraded,
        ),
        'schema 4 history restore',
    );
    check($restoredFour['revision'] === 3, 'the pre-upgrade save is restored');
    $afterRestore = $upload($restoredFour['profile']);
    $afterRestore->schemaVersion = 5;
    $resumed = status(
        200,
        callApi(
            'PUT',
            'towns/' . $upgradedId,
            ['baseRevision' => 3, 'uploadId' => uuid(), 'profile' => $afterRestore],
            $upgraded,
        ),
        'sync after the schema 4 restore',
    );
    check(
        $resumed['revision'] === 4 && !isset($resumed['correction']),
        'the next ordinary sync after the restore is accepted as is',
    );
    // A schema 4 copy of a schema 5 snapshot is not a save this town held under schema 4:
    // accepting it would write the newer town back under the older schema.
    $startRun = function (array $saved, int $base) use ($upload, $upgradedId, $upgraded): array {
        $started = $upload($saved['profile']);
        $started->issuedRun++;
        $started->integrity->actions = [
            (object) [
                'sequence' => $saved['integrity']['ackSequence'] + 1,
                'id' => uuid(),
                'kind' => 'run-start',
                'data' => (object) [
                    'runId' => $started->issuedRun,
                    'mode' => 'normal',
                    'levelId' => 1,
                    'at' => time() * 1000,
                ],
            ],
        ];
        $synced = status(
            200,
            callApi(
                'PUT',
                'towns/' . $upgradedId,
                ['baseRevision' => $base, 'uploadId' => uuid(), 'profile' => $started],
                $upgraded,
            ),
            'schema 5 puzzle start',
        );
        check(
            $synced['revision'] === $base + 1 && !isset($synced['correction']),
            'a schema 5 puzzle start syncs as is',
        );
        return $synced;
    };
    // Revision 5 has state only schema 5 ever held; revision 6 moves it into history.
    $fifthOnly = $startRun($resumed, 4);
    $startRun($fifthOnly, 5);
    $relabelled = $upload($fifthOnly['profile']);
    $relabelled->schemaVersion = 4;
    unset($relabelled->integrity->checkpoint);
    check(
        status(
            422,
            callApi(
                'PUT',
                'towns/' . $upgradedId . '/resolve',
                ['baseRevision' => 6, 'uploadId' => uuid(), 'profile' => $relabelled],
                $upgraded,
            ),
            'schema 4 copy of a schema 5 snapshot',
        )['code'] === 'save_rules_unsupported',
        'a schema 4 restore matching only a schema 5 snapshot is refused',
    );
    check(
        (int) $db->get()->fetchOne('SELECT revision FROM towns WHERE id=?', [$upgradedId]) === 6 &&
            json_decode(
                (string) $db
                    ->get()
                    ->fetchOne('SELECT profile FROM towns WHERE id=?', [$upgradedId]),
            )->schemaVersion === 5,
        'the town keeps its schema 5 save',
    );
    // A legacy modernization asking three puzzles syncs as the game loads it: normalizeTown()
    // clamps required and wins to the offer's two runs, and the server agrees.
    $legacyProfile = json_decode(json_encode($saveRules->defaultProfile));
    $legacyProfile->town->era = 'river-rail';
    $legacyProfile->town->buildings->well = 3;
    $legacyProfile->town->buildingEras->well = 'frontier';
    $legacyProfile->town->buildingEraLevels->well = 0;
    $legacyProfile->town->projects = (object) [
        'well' => (object) [
            'id' => 'well',
            'type' => 'modernization',
            'stage' => 3,
            'fromEra' => 'frontier',
            'targetEra' => 'river-rail',
            'eraLevel' => 1,
            'wins' => 3,
            'required' => 3,
            'cost' => 100,
        ],
    ];
    $legacyProfile->integrity = (object) [
        'version' => 1,
        'epoch' => uuid(),
        'baseSequence' => 0,
        'clientAt' => time() * 1000,
        'actions' => [],
    ];
    $legacyBody = townBody('Legacy Works');
    $legacyBody['profile'] = $legacyProfile;
    $legacy = status(200, callApi('POST', 'towns', $legacyBody, $upgraded), 'legacy project town');
    $loaded = $upload($legacy['profile']);
    $loaded->town->projects->well->required = 2;
    $loaded->town->projects->well->wins = 2;
    $legacySync = status(
        200,
        callApi(
            'PUT',
            'towns/' . $legacy['townId'],
            ['baseRevision' => 1, 'uploadId' => uuid(), 'profile' => $loaded],
            $upgraded,
        ),
        'legacy project sync',
    );
    check(
        !isset($legacySync['correction']) &&
            $legacySync['profile']['town']['projects']['well']['required'] === 2 &&
            $legacySync['profile']['town']['projects']['well']['wins'] === 2,
        'a legacy project clamped by the game syncs without a correction ' .
            json_encode($legacySync['correction'] ?? null),
    );
    // Without its checkpoint, an exact copy of a stored snapshot is proof enough.
    $copy = $upload($preUpgrade['profile']);
    unset($copy->integrity->checkpoint);
    check(
        status(
            200,
            callApi(
                'PUT',
                'towns/' . $upgradedId . '/resolve',
                ['baseRevision' => 6, 'uploadId' => uuid(), 'profile' => $copy],
                $upgraded,
            ),
            'schema 4 snapshot restore without checkpoint',
        )['revision'] === 7,
        'a schema 4 restore matching a stored snapshot is accepted',
    );
    status(200, callApi('POST', 'auth/revoke-all', (object) [], $a), 'revoke all');
    status(401, callApi('GET', 'account', null, $a), 'revoked session');
    status(
        200,
        callApi('DELETE', 'account', ['confirmation' => 'DELETE MY ACCOUNT'], $b),
        'delete account',
    );
    status(401, callApi('GET', 'account', null, $b), 'deleted account session');
    echo "Save API checks passed ($count assertions).\n";
} finally {
    cleanup();
}
