<?php
// The player's own data: overview, export, email change and complete account erasure,
// including that other players keep the visits an erased account paid them.
require __DIR__ . '/support.php';
use App\{AdminAuth, AdminService};
$dataTestIp = '127.' . random_int(1, 254) . '.' . random_int(1, 254) . '.' . random_int(1, 254);
function dataApi(
    string $method,
    string $path,
    mixed $body = null,
    array $session = [],
    array $headers = [],
): array {
    global $dataTestIp;
    return callApi($method, $path, $body, $session, $headers + ['REMOTE_ADDR' => $dataTestIp]);
}
function email(string $id): string
{
    global $db;
    return (string) $db->get()->fetchOne('SELECT email FROM players WHERE id=?', [$id]);
}
// Opens a shared town and records one live visit, then leaves.
function visit(string $publicId, array $session): void
{
    $presence = 'villages/' . $publicId . '/presence';
    $token = bin2hex(random_bytes(32));
    status(
        200,
        dataApi(
            'POST',
            $presence,
            ['token' => $token, 'browserToken' => bin2hex(random_bytes(32)), 'sequence' => 1],
            $session,
        ),
        'join',
    );
    status(200, dataApi('DELETE', $presence, ['token' => $token, 'sequence' => 2]), 'leave');
}
function shared(array $owner, string $name): array
{
    $body = townBody($name);
    $town = status(200, dataApi('POST', 'towns', $body, $owner), 'create ' . $name);
    $town['publicId'] = status(
        200,
        dataApi(
            'PATCH',
            'towns/' . $town['townId'] . '/settings',
            ['baseRevision' => 1, 'name' => $name, 'isPublic' => true],
            $owner,
        ),
        'share ' . $name,
    )['publicId'];
    return $town;
}
function guests(string $townId, array $owner): array
{
    return status(200, dataApi('GET', 'towns/' . $townId . '/visitors', null, $owner), 'guests');
}
try {
    // Its own address keeps the shared 127.0.0.1 sign-in limit for the other suites.
    $host = account(['REMOTE_ADDR' => $dataTestIp]);
    $named = account(['REMOTE_ADDR' => $dataTestIp]);
    $nameless = account(['REMOTE_ADDR' => $dataTestIp]);
    $private = account(['REMOTE_ADDR' => $dataTestIp]);
    $hostTown = shared($host, 'Lantern Rest');
    $namedHome = shared($named, 'Copper Ridge');
    // No public name: the guestbook shows "Mayor of Dust Flats" until the account goes.
    $dustFlats = status(
        200,
        dataApi('POST', 'towns', townBody('Dust Flats'), $nameless),
        'nameless home',
    );
    $privateHome = status(
        200,
        dataApi('POST', 'towns', townBody('Quiet Hollow'), $private),
        'private home',
    );
    status(
        200,
        dataApi('PATCH', 'account/profile', ['displayName' => 'Clementine'], $named),
        'public name',
    );
    $privacy = status(
        200,
        dataApi(
            'PATCH',
            'account/profile',
            ['displayName' => 'Hidden Mayor', 'anonymousVisits' => true],
            $private,
        ),
        'private visits',
    );
    check($privacy['profile']['anonymousVisits'] === true, 'private visits are saved');
    $kept = status(
        200,
        dataApi('PATCH', 'account/profile', ['displayName' => 'Hidden Mayor'], $private),
        'rename keeps the choice',
    );
    check($kept['profile']['anonymousVisits'] === true, 'an update without the choice keeps it');
    status(
        422,
        dataApi(
            'PATCH',
            'account/profile',
            ['displayName' => 'Hidden Mayor', 'anonymousVisits' => 'yes'],
            $private,
        ),
        'private visits need a boolean',
    );

    // Three signed-in visitors, the named one twice; a signed-out visit never counts.
    visit($hostTown['publicId'], $named);
    visit($hostTown['publicId'], $named);
    visit($hostTown['publicId'], $nameless);
    visit($hostTown['publicId'], $private);
    visit($hostTown['publicId'], []);
    $before = guests($hostTown['townId'], $host);
    check($before['uniqueVisitors'] === 3, 'signed-in visitors count once each');
    $hidden = array_values(
        array_filter($before['history'], fn($v) => $v['name'] === '' && $v['townName'] === null),
    );
    check(
        count($hidden) === 2 && array_column($hidden, 'publicId') === [null, null],
        'a private visit shows neither name nor home town, like a signed-out one',
    );
    check(
        count(array_filter($before['history'], fn($v) => $v['townName'] === 'Dust Flats')) === 1,
        'a visitor without a public name shows their home town',
    );
    check(
        count(array_filter($before['history'], fn($v) => $v['name'] === 'Clementine')) === 2 &&
            in_array($namedHome['publicId'], array_column($before['history'], 'publicId'), true),
        'a named visitor links their shared home town',
    );
    $privateTravels = (int) $db
        ->get()
        ->fetchOne(sprintf(App\Honours::TRAVELS, 'id'), [$privateHome['townId']]);
    check($privateTravels === 1, 'a private visit still counts for the visitor’s travels');

    // A visitor deletes their home town: the guestbook keeps its name as a former town,
    // and the visit keeps counting, also once cleanup removes the town for good.
    $dust = fn() => array_values(
        array_filter(
            guests($hostTown['townId'], $host)['history'],
            fn($v) => $v['townName'] === 'Dust Flats',
        ),
    );
    check(
        count($dust()) === 1 && $dust()[0]['townGone'] === false,
        'a live home town is not marked gone',
    );
    status(
        200,
        dataApi(
            'DELETE',
            'towns/' . $dustFlats['townId'],
            ['baseRevision' => 1, 'confirmation' => 'Dust Flats'],
            $nameless,
        ),
        'delete home town',
    );
    check(
        count($dust()) === 1 &&
            $dust()[0]['townGone'] === true &&
            $dust()[0]['publicId'] === null &&
            guests($hostTown['townId'], $host)['uniqueVisitors'] === 3,
        'a deleted home town stays named, marked gone, and its visit still counts',
    );
    $db->get()->delete('towns', ['id' => $dustFlats['townId']]);
    check(
        count($dust()) === 1 &&
            $dust()[0]['townGone'] === true &&
            guests($hostTown['townId'], $host)['uniqueVisitors'] === 3,
        'the name and count survive the purge of the deleted town',
    );
    $live = array_filter(
        guests($hostTown['townId'], $host)['history'],
        fn($v) => $v['townName'] === 'Copper Ridge' && $v['townGone'] === false,
    );
    check(count($live) === 2, 'other visitors’ towns are not marked gone');

    // Every table has a decision, so data a new migration keeps about a player cannot be
    // left out of the export and the privacy notice. Name the export's key, or say why the
    // player does not find it there.
    $inventory = [
        'activity_days' => 'activity.activeDays',
        'email_changes' => 'account.pendingEmailChange',
        'helmet_finds' => 'astronautFinds',
        'hidden_finds' => 'wanderersFinds',
        'player_activity' => 'activity.lastIpAddress',
        'player_distinctions' => 'distinctions',
        'player_profiles' => 'publicProfile.publicName',
        'players' => 'account',
        'saloon_collections' => 'towns.0.saloonCollectedByVisitorAt',
        'sessions' => 'signedInDevices',
        'town_favourites' => 'favouriteTowns',
        'town_history' => 'towns.0.earlierSaves',
        'town_sync_rejections' => 'refusedCloudSaves',
        'town_travels' => 'towns.0.otherPlayersTownsVisited',
        'towns' => 'towns',
        'visitor_visits' => 'visitsMade',
    ];
    $notExported = [
        'admin_audit' => 'staff actions, kept by player ID only',
        'admin_sessions' => 'staff',
        'admin_settings' => 'site settings',
        'admins' => 'staff',
        'identities' => 'a hash of the email address the export already gives',
        'limits' => 'short-lived request counters under hashed keys',
        'login_intents' => 'a sign-in link of the last minutes, stored as a hash',
        'player_distinction_revocations' => 'staff decisions against cheating',
        'schema_versions' => 'no player data',
        'town_guests' => 'a queue migration 14 emptied',
        'visitor_leases' => 'a visit in progress, exported as its visit',
    ];
    $unquoted = fn(string $name) => strtolower(
        preg_replace('/^.*\./', '', str_replace(['"', '`'], '', $name)),
    );
    // The text columns of every table: IDs, email addresses, hashes, names and saves.
    $columns = [];
    foreach ($db->get()->createSchemaManager()->introspectTables() as $table) {
        $columns[$unquoted($table->getObjectName()->toString())] = array_map(
            fn($column) => $unquoted($column->getObjectName()->toString()),
            array_filter(
                $table->getColumns(),
                fn($column) => $column->getType() instanceof \Doctrine\DBAL\Types\StringType ||
                    $column->getType() instanceof \Doctrine\DBAL\Types\TextType,
            ),
        );
    }
    $undecided = array_diff(array_keys($columns), array_keys($inventory), array_keys($notExported));
    check(
        $undecided === [],
        'backend/tests/player-data.php needs a decision for the new table ' .
            implode(', ', $undecided) .
            ': export it in PlayerData::export(), name it in the privacy notice, then list it',
    );
    $dropped = array_diff(array_keys($inventory + $notExported), array_keys($columns));
    check(
        $dropped === [],
        'remove the dropped table ' . implode(', ', $dropped) . ' from the lists',
    );

    // Overview and export of the named visitor.
    status(401, dataApi('GET', 'account/data'), 'overview needs sign in');
    status(401, dataApi('GET', 'account/export'), 'export needs sign in');
    $summary = status(200, dataApi('GET', 'account/data', null, $named), 'overview');
    check(
        $summary['email'] === email($named['id']) &&
            $summary['publicName'] === 'Clementine' &&
            $summary['towns'] === 1 &&
            $summary['savedVersions'] === 1 &&
            $summary['refusedSaves'] === 0 &&
            $summary['visits'] === 2 &&
            $summary['townsVisited'] === 1 &&
            $summary['sessions'] === 1 &&
            $summary['emailSignIns'] === 1 &&
            $summary['lastIp'] === $dataTestIp &&
            $summary['activeDays'] === 1 &&
            $summary['pendingEmail'] === null,
        'the overview counts what is kept ' . json_encode($summary),
    );
    // Two ranks of one family are one honour, as on the town card, and an honour held in
    // two towns counts once. Deleted towns and unknown IDs count nothing.
    $collector = account(['REMOTE_ADDR' => $dataTestIp]);
    $honoured = function (string $name, array $ranks) use ($collector): string {
        $body = townBody($name);
        $body['profile']->honours = [
            'version' => 9,
            'earned' => array_fill_keys($ranks, ['at' => 1000, 'version' => 1]),
        ];
        return status(200, dataApi('POST', 'towns', $body, $collector), $name)['townId'];
    };
    $honourCount = fn() => status(
        200,
        dataApi('GET', 'account/data', null, $collector),
        'honours overview',
    )['honours'];
    check($honourCount() === 0, 'an account without towns holds no honours');
    $honoured('First Seam', ['fusion-bronze', 'fusion-gold', 'stars-bronze', 'from-the-future']);
    check($honourCount() === 2, 'the overview counts honours, not their ranks');
    $second = $honoured('Second Seam', ['fusion-silver', 'forge-bronze']);
    check($honourCount() === 3, 'an honour held in two towns counts once');
    $db->get()->update('towns', ['deleted_at' => time()], ['id' => $second]);
    check($honourCount() === 2, 'a deleted town’s honours are not counted');
    // A long-played town: every rank of the catalog among more unknown IDs than are kept.
    $ranks = App\PublicTown::schema()['honours']['definitions'];
    $known = array_keys($ranks);
    $mixed = [];
    foreach ($known as $index => $id) {
        array_push($mixed, "later-$index-gold", $id);
    }
    $db->get()->delete('towns', ['player_id' => $collector['id']]);
    $honoured('Full Seam', $mixed);
    $every = count(array_unique(array_column($ranks, 'family')));
    check(count($known) > 40 && $honourCount() === $every, 'every honour of a long save counts');
    $card = status(200, dataApi('GET', 'account', null, $collector), 'town card')['towns'][0];
    $earned = $card['summary']['honours']['earned'];
    check(
        array_diff($known, $earned) === [] && count($earned) === count($known) + 32,
        'the town card lists every known rank and a bounded number of unknown ones',
    );
    $db->get()->insert('helmet_finds', [
        'player_id' => $named['id'],
        'found_at' => time() - 60,
        'town_id' => $namedHome['townId'],
        'host_town_id' => $hostTown['townId'],
    ]);
    $db->get()->insert('hidden_finds', [
        'player_id' => $named['id'],
        'kind' => 'wanderers',
        'found_at' => time() - 60,
        'town_id' => $namedHome['townId'],
        'host_town_id' => $hostTown['townId'],
    ]);
    // Retained support comparisons remain exportable even when their cloud
    // revision has already left the five-save history.
    $rejectedRow = $db
        ->get()
        ->fetchAssociative('SELECT * FROM towns WHERE id=?', [$namedHome['townId']]);
    App\SyncRejections::record(
        $db->get(),
        $rejectedRow,
        json_encode(profile(999)),
        ['town' => ['coins' => 25]],
        App\SyncRejections::rejection(
            new App\ApiError(422, 'The uploaded coins do not match.', [
                'code' => 'save_integrity_mismatch',
                'field' => 'town.coins',
                'check' => 'coins',
                'server' => 25,
                'client' => 999,
            ]),
            '1.2.1+0123456789ab',
        ),
    );
    $db->get()->update(
        'towns',
        ['profile' => json_encode(profile(26)), 'revision' => 7],
        ['id' => $namedHome['townId']],
    );
    check(
        status(200, dataApi('GET', 'account/data', null, $named), 'overview')['refusedSaves'] === 1,
        'the overview counts refused cloud saves',
    );
    // Rows for the tables these journeys leave empty, so the export and the erasure of each
    // table are tested with a value.
    foreach (
        [
            'town_favourites' => [
                'player_id' => $named['id'],
                'town_id' => $hostTown['townId'],
                'created_at' => time(),
            ],
            'town_history' => [
                'town_id' => $namedHome['townId'],
                'revision' => 6,
                'profile' => json_encode(profile(24)),
                'saved_at' => time(),
            ],
            'saloon_collections' => [
                'town_id' => $namedHome['townId'],
                'collected_at' => time(),
            ],
            'player_distinctions' => [
                'player_id' => $named['id'],
                'distinction_id' => 'player-alpha',
                'awarded_at' => time(),
            ],
            'email_changes' => [
                'token_hash' => $auth->hash(bin2hex(random_bytes(32))),
                'player_id' => $named['id'],
                'email' => 'erased-' . bin2hex(random_bytes(6)) . '@example.test',
                'expires_at' => time() + 900,
            ],
            'login_intents' => [
                'token_hash' => $auth->hash(bin2hex(random_bytes(32))),
                'email' => email($named['id']),
                'expires_at' => time() + 900,
            ],
            'player_distinction_revocations' => [
                'player_id' => $named['id'],
                'distinction_id' => 'erasure-revoked',
                'revoked_at' => time(),
            ],
            'town_guests' => [
                'town_id' => $namedHome['townId'],
                'name' => 'Clementine',
                'visited_at' => time(),
            ],
            'visitor_leases' => [
                'token_hash' => $auth->hash(bin2hex(random_bytes(32))),
                'town_id' => $namedHome['townId'],
                'expires_at' => time() + 45,
            ],
            'admin_audit' => [
                'at' => time(),
                'admin' => 'player-data-test',
                'action' => 'player_signed_out',
                'target' => $named['id'],
            ],
        ]
        as $table => $row
    ) {
        $db->get()->insert($table, $row);
    }
    $export = status(200, dataApi('GET', 'account/export', null, $named), 'export');
    foreach ($inventory as $table => $path) {
        $value = $export;
        foreach (explode('.', $path) as $key) {
            check(
                is_array($value) && array_key_exists($key, $value),
                "the export has $path for the table $table",
            );
            $value = $value[$key];
        }
        check(!in_array($value, [null, [], '', 0], true), "the export fills $path from $table");
    }
    $refused = $export['refusedCloudSaves'];
    check(
        count($refused) === 1 &&
            $refused[0]['townId'] === $namedHome['townId'] &&
            $refused[0]['town'] === 'Copper Ridge' &&
            $refused[0]['revision'] === 1 &&
            $refused[0]['code'] === 'save_integrity_mismatch' &&
            $refused[0]['field'] === 'town.coins' &&
            $refused[0]['reason'] === 'The uploaded coins do not match.' &&
            $refused[0]['outcome'] === 'rejected' &&
            $refused[0]['gameBuild'] === '1.2.1+0123456789ab' &&
            $refused[0]['findings'] === [
                ['field' => 'town.coins', 'check' => 'coins', 'server' => 25, 'client' => 999],
            ] &&
            $refused[0]['upload']['town']['coins'] === 999 &&
            $refused[0]['cloud']['town']['coins'] === 25 &&
            $refused[0]['expected']['town']['coins'] === 25 &&
            strtotime($refused[0]['refusedAt']) !== false,
        'export includes the complete private support comparison',
    );
    check(
        $export['account']['email'] === email($named['id']) &&
            $export['account']['id'] === $named['id'] &&
            $export['publicProfile']['publicName'] === 'Clementine' &&
            $export['activity']['lastIpAddress'] === $dataTestIp &&
            count($export['activity']['activeDays']) === 1 &&
            count($export['signedInDevices']) === 1 &&
            $export['towns'][0]['name'] === 'Copper Ridge' &&
            $export['towns'][0]['save']['town']['coins'] === 26 &&
            count($export['towns'][0]['earlierSaves']) === 1 &&
            count($export['visitsMade']) === 2 &&
            $export['visitsMade'][0]['town'] === 'Lantern Rest' &&
            $export['visitsMade'][0]['shownAs'] === 'Clementine' &&
            count($export['astronautFinds']) === 1 &&
            $export['astronautFinds'][0]['foundIn'] === 'Lantern Rest' &&
            $export['astronautFinds'][0]['rewardedTown'] === 'Copper Ridge' &&
            array_keys($export['astronautFinds'][0]) === ['foundIn', 'rewardedTown', 'foundAt'] &&
            count($export['wanderersFinds']) === 1 &&
            $export['wanderersFinds'][0]['foundIn'] === 'Lantern Rest',
        'the export holds the account, activity, towns and visits ' .
            json_encode(array_diff_key($export, ['towns' => 1])),
    );
    status(
        200,
        dataApi('PUT', 'villages/' . $hostTown['publicId'] . '/favourite', (object) [], $named),
        'favourite the host',
    );
    $shown = status(200, dataApi('GET', 'account/export', null, $named), 'shared host export');
    check(
        $shown['favouriteTowns'][0]['town'] === 'Lantern Rest' &&
            $shown['visitsMade'][0]['from'] === 'Copper Ridge',
        'the export names a shared favourite and the home town a visit was made from',
    );
    // A name the host chose after unsharing was never shown to this visitor.
    $db->get()->update(
        'towns',
        ['listed' => 0, 'name' => 'Private Valley'],
        ['id' => $hostTown['townId']],
    );
    $unshared = status(200, dataApi('GET', 'account/export', null, $named), 'unshared host export');
    check(
        !str_contains(json_encode($unshared), 'Private Valley') &&
            $unshared['visitsMade'][0]['town'] === null &&
            $unshared['visitsMade'][0]['from'] === 'Copper Ridge' &&
            count($unshared['favouriteTowns']) === 1 &&
            $unshared['favouriteTowns'][0]['town'] === null &&
            $unshared['astronautFinds'][0]['foundIn'] === null &&
            $unshared['astronautFinds'][0]['rewardedTown'] === 'Copper Ridge',
        'the export never names a town that is no longer shared',
    );
    $db->get()->update(
        'towns',
        ['listed' => 1, 'name' => 'Lantern Rest'],
        ['id' => $hostTown['townId']],
    );
    $hostExport = status(200, dataApi('GET', 'account/export', null, $host), 'host export');
    $deletedRow = $db
        ->get()
        ->fetchAssociative('SELECT * FROM towns WHERE id=?', [$privateHome['townId']]);
    App\SyncRejections::record(
        $db->get(),
        $deletedRow,
        json_encode(profile(500)),
        null,
        App\SyncRejections::rejection(new App\ApiError(422, 'No replay available.'), null),
    );
    App\SaveService::tombstone($db->get(), $privateHome['townId']);
    $deletedExport = status(
        200,
        dataApi('GET', 'account/export', null, $private),
        'deleted-town comparison export',
    );
    check(
        count($deletedExport['refusedCloudSaves']) === 1 &&
            $deletedExport['refusedCloudSaves'][0]['expected'] === null &&
            $deletedExport['towns'][0]['deletedAt'] !== null,
        'retained comparisons for soft-deleted towns remain exportable',
    );
    $hostJson = json_encode($hostExport);
    check(
        $hostExport['refusedCloudSaves'] === [] &&
            $hostExport['towns'][0]['differentSignedInVisitors'] === 3 &&
            !str_contains($hostJson, 'Clementine') &&
            !str_contains($hostJson, email($named['id'])),
        'a host’s export counts visitors without naming them',
    );
    check(
        !str_contains(json_encode($export), $named['cookie']) &&
            !str_contains(json_encode($export), $named['csrf']),
        'the export holds no session secret',
    );
    for ($i = 1; $i < 10; $i++) {
        dataApi('GET', 'account/export', null, $named);
    }
    status(429, dataApi('GET', 'account/export', null, $named), 'export rate limit');

    // Email change: the link to the new address proves it; the old address lets go.
    $old = email($nameless['id']);
    status(
        422,
        dataApi('POST', 'account/email', ['email' => 'not an email'], $nameless),
        'invalid address',
    );
    status(
        422,
        dataApi('POST', 'account/email', ['email' => strtoupper($old)], $nameless),
        'same address',
    );
    status(
        403,
        callApi('POST', 'account/email', ['email' => 'x@example.test'], $nameless, [
            'HTTP_X_CSRF_TOKEN' => 'bad',
        ]),
        'email change csrf',
    );
    $new = 'moved-' . bin2hex(random_bytes(6)) . '@example.test';
    status(
        200,
        dataApi('POST', 'account/email', ['email' => $new], $nameless),
        'request email change',
    );
    check(email($nameless['id']) === $old, 'nothing changes before confirmation');
    check(
        status(200, dataApi('GET', 'account/data', null, $nameless), 'pending')['pendingEmail'] ===
            $new,
        'the overview shows the pending address',
    );
    // The mailed token is unknown here, so replace the stored hash with a known one.
    $token = bin2hex(random_bytes(32));
    $db->get()->update(
        'email_changes',
        ['token_hash' => $auth->hash($token)],
        ['player_id' => $nameless['id']],
    );
    status(
        422,
        dataApi('POST', 'account/email/confirm', ['token' => 'nope']),
        'malformed confirmation',
    );
    $confirmed = status(
        200,
        dataApi('POST', 'account/email/confirm', ['token' => $token]),
        'confirm without a session',
    );
    check(
        $confirmed === ['email' => $new] && email($nameless['id']) === $new,
        'the account now uses the new address',
    );
    status(
        401,
        dataApi('POST', 'account/email/confirm', ['token' => $token]),
        'a used link expires',
    );
    check(
        !$db
            ->get()
            ->fetchOne('SELECT email_hash FROM identities WHERE email_hash=?', [
                $auth->identityHash($old),
            ]),
        'the old address leaves no identity row',
    );
    status(200, dataApi('GET', 'account', null, $nameless), 'the session survives the change');
    // An address another account already uses is refused when the link is opened.
    $taken = email($host['id']);
    status(200, dataApi('POST', 'account/email', ['email' => $taken], $nameless), 'request');
    $db->get()->update(
        'email_changes',
        ['token_hash' => $auth->hash($token)],
        ['player_id' => $nameless['id']],
    );
    status(
        409,
        dataApi('POST', 'account/email/confirm', ['token' => $token]),
        'address taken by another account',
    );
    $db->get()->update(
        'email_changes',
        ['expires_at' => time() - 1],
        ['player_id' => $nameless['id']],
    );
    status(401, dataApi('POST', 'account/email/confirm', ['token' => $token]), 'expired link');

    // A page still showing the host's account, in a browser where the named visitor signed in
    // since: the session and its CSRF token are valid, but for the other account.
    $hostPage = ['HTTP_X_ACCOUNT_ID' => $host['id']];
    $profileBefore = status(200, dataApi('GET', 'account/profile', null, $named), 'profile')[
        'profile'
    ];
    $emailBefore = email($named['id']);
    $pendingEmail = fn() => $db
        ->get()
        ->fetchAllAssociative('SELECT * FROM email_changes WHERE player_id=?', [$named['id']]);
    $pendingBefore = $pendingEmail();
    // Towns are refused before they are looked up: a 404 would read as a deleted town.
    $elsewhere = '11111111-1111-4111-8111-111111111111';
    $upload = ['baseRevision' => 0, 'uploadId' => uuid(), 'profile' => profile()];
    foreach (
        [
            ['GET', 'account/data', null],
            ['GET', 'account/export', null],
            ['GET', 'account/profile', null],
            [
                'PATCH',
                'account/profile',
                [
                    'displayName' => 'Wrong Mayor',
                    'visitingTownId' => null,
                    'anonymousVisits' => true,
                ],
            ],
            [
                'POST',
                'account/email',
                ['email' => 'wrong-' . bin2hex(random_bytes(4)) . '@example.test'],
            ],
            ['POST', 'auth/logout', new stdClass()],
            ['POST', 'auth/revoke-all', new stdClass()],
            ['DELETE', 'account', ['confirmation' => 'DELETE MY ACCOUNT']],
            ['GET', 'account', null],
            ['GET', 'towns/' . $elsewhere, null],
            ['PUT', 'towns/' . $elsewhere, $upload],
            ['POST', 'towns', ['townId' => $elsewhere, 'name' => 'Wrong Account', ...$upload]],
            ['GET', 'villages/favourites', null],
            ['PUT', 'villages/' . str_repeat('a', 32) . '/favourite', new stdClass()],
        ]
        as [$method, $path, $body]
    ) {
        $refused = status(
            409,
            dataApi($method, $path, $body, $named, $hostPage),
            "$method $path for another account",
        );
        check(($refused['code'] ?? null) === 'account_changed', "$method $path says why");
    }
    check(
        status(200, dataApi('GET', 'account/profile', null, $named), 'still signed in')[
            'profile'
        ] === $profileBefore &&
            email($named['id']) === $emailBefore &&
            $pendingEmail() === $pendingBefore,
        'a refused page changed nothing on the signed-in account',
    );
    status(
        200,
        dataApi('GET', 'account/data', null, $named, ['HTTP_X_ACCOUNT_ID' => $named['id']]),
        'a page that names its own account',
    );

    // Erasure: every visitor deletes their account; the host keeps all three visits.
    $traces = [$namedHome['townId'], $privateHome['townId']];
    foreach ([$named['id'], $nameless['id'], $private['id']] as $id) {
        array_push(
            $traces,
            $id,
            email($id),
            $auth->identityHash(email($id)),
            $auth->visitorKey($id),
        );
    }
    // The columns of a table that still name one of these accounts, also inside a longer text.
    $pointing = fn(string $table) => array_filter(
        $columns[$table],
        fn($name) => (bool) $db
            ->get()
            ->fetchOne(
                "SELECT COUNT(*) FROM $table WHERE " .
                    implode(' OR ', array_fill(0, count($traces), "$name LIKE ?")),
                array_map(fn($trace) => "%$trace%", $traces),
            ),
    );
    $ofPlayers = array_filter(
        array_keys($notExported),
        fn($table) => array_intersect($columns[$table], [
            'player_id',
            'town_id',
            'email',
            'email_hash',
            'target',
        ]),
    );
    foreach ([...array_keys($inventory), ...$ofPlayers] as $table) {
        check(
            $pointing($table) !== [],
            "$table needs a row of an erased account here, or its erasure is not tested",
        );
    }
    $namedEmail = email($named['id']);
    status(
        422,
        dataApi('DELETE', 'account', ['confirmation' => 'delete'], $named),
        'deletion needs the phrase',
    );
    status(
        200,
        dataApi('DELETE', 'account', ['confirmation' => 'DELETE MY ACCOUNT'], $named),
        'delete the named visitor',
    );
    status(
        200,
        dataApi('DELETE', 'account', ['confirmation' => 'DELETE MY ACCOUNT'], $nameless),
        'delete the nameless visitor',
    );
    // The admin panel erases the same way.
    $admin = new AdminService($db, new AdminAuth($db, $auth), $saves, $public);
    $admin->deletePlayer('player-data-test', $private['id'], [
        'confirmation' => email($private['id']),
    ]);
    $after = guests($hostTown['townId'], $host);
    check(
        $after['uniqueVisitors'] === 3,
        'visits keep counting after their visitors erase their accounts ' .
            json_encode($after['uniqueVisitors']),
    );
    check(
        count($after['history']) === count($before['history']) &&
            count(
                array_filter(
                    $after['history'],
                    fn($v) => $v['name'] === '' &&
                        $v['townName'] === null &&
                        $v['publicId'] === null,
                ),
            ) === count($after['history']),
        'the guestbook keeps the visits without any name or home town',
    );
    $keys = $db
        ->get()
        ->fetchAllAssociative(
            'SELECT visitor_key,COUNT(*) AS visits FROM visitor_visits WHERE town_id=? AND signed_in=1 GROUP BY visitor_key',
            [$hostTown['townId']],
        );
    check(
        count($keys) === 3 &&
            in_array(2, array_map('intval', array_column($keys, 'visits')), true) &&
            !array_intersect(array_column($keys, 'visitor_key'), [
                $auth->visitorKey($named['id']),
                $auth->visitorKey($nameless['id']),
                $auth->visitorKey($private['id']),
            ]),
        'each erased visitor keeps one key unrelated to the account',
    );
    // Whatever table a later migration adds, none may still point at an erased account. Only
    // the target of a staff action keeps the player ID.
    foreach (array_keys($columns) as $table) {
        $left = array_diff($pointing($table), $table === 'admin_audit' ? ['target'] : []);
        check($left === [], "an erased account is still named in $table: " . implode(', ', $left));
    }
    check(
        (int) $db
            ->get()
            ->fetchOne('SELECT COUNT(*) FROM town_sync_rejections WHERE town_id IN (?,?)', [
                $namedHome['townId'],
                $privateHome['townId'],
            ]) === 0,
        'account erasure immediately removes retained support comparisons',
    );
    check(
        !$db
            ->get()
            ->fetchOne('SELECT email_hash FROM identities WHERE email_hash IN (?,?)', [
                $auth->identityHash($namedEmail),
                $auth->identityHash($new),
            ]) &&
            !$db->get()->fetchOne('SELECT email FROM login_intents WHERE email=?', [$namedEmail]),
        'the erased email leaves no identity row or sign-in link',
    );
    check(
        !str_contains(
            json_encode(
                $db
                    ->get()
                    ->fetchAllAssociative('SELECT * FROM visitor_visits WHERE town_id=?', [
                        $hostTown['townId'],
                    ]),
            ),
            'Clementine',
        ),
        'no erased public name stays in the guestbook',
    );
    status(401, dataApi('GET', 'account/data', null, $named), 'the erased session is gone');

    // A traveller keeps counting a village its owner deletes, purges and erases.
    $owner = account(['REMOTE_ADDR' => $dataTestIp]);
    $traveller = account(['REMOTE_ADDR' => $dataTestIp]);
    $village = shared($owner, 'Far Meadow');
    $home = status(200, dataApi('POST', 'towns', townBody('Wander Rest'), $traveller), 'home');
    visit($village['publicId'], $traveller);
    visit($village['publicId'], $traveller);
    $travels = fn() => (int) $db
        ->get()
        ->fetchOne(sprintf(App\Honours::TRAVELS, 'id'), [$home['townId']]);
    check($travels() === 1, 'a village visited twice is one travel');
    status(
        200,
        dataApi(
            'DELETE',
            'towns/' . $village['townId'],
            ['baseRevision' => 1, 'confirmation' => 'Far Meadow'],
            $owner,
        ),
        'owner deletes the village',
    );
    check($travels() === 1, 'a deleted village still counts');
    $db->get()->delete('towns', ['id' => $village['townId']]);
    check($travels() === 1, 'a purged village still counts');
    $second = shared($owner, 'Near Meadow');
    visit($second['publicId'], $traveller);
    check($travels() === 2, 'another village of the same owner counts too');
    status(
        200,
        dataApi('DELETE', 'account', ['confirmation' => 'DELETE MY ACCOUNT'], $owner),
        'owner erases their account',
    );
    check($travels() === 2, 'an erased owner’s villages still count for the traveller');
    $travelExport = status(200, dataApi('GET', 'account/export', null, $traveller), 'export');
    check(
        $travelExport['towns'][0]['otherPlayersTownsVisited'] === 2,
        'the export counts the traveller’s travels',
    );
    status(
        200,
        dataApi('DELETE', 'account', ['confirmation' => 'DELETE MY ACCOUNT'], $traveller),
        'the traveller erases their account',
    );
    check(
        !$db
            ->get()
            ->fetchOne('SELECT origin_town_id FROM town_travels WHERE origin_town_id=?', [
                $home['townId'],
            ]),
        'the traveller’s own travels leave with their towns',
    );
    // Saves and support comparisons export in their keyset order even when timestamps tie,
    // each large row read once by its key rather than sorted again for every page.
    $archivist = account(['REMOTE_ADDR' => $dataTestIp]);
    $tied = time() - 100;
    $archiveTowns = [];
    $archiveRejections = [];
    $reject = function (string $town, int $at) use ($db, &$archiveRejections) {
        $id = bin2hex(random_bytes(16));
        $db->get()->insert('town_sync_rejections', [
            'id' => $id,
            'town_id' => $town,
            'rejected_at' => $at,
            'revision' => 1,
            'code' => 'test',
            'field' => 'town.coins',
            'message' => 'ARCHIVE-' . $id,
            'upload' => '{}',
            'cloud' => '{}',
            'expected' => null,
        ]);
        $archiveRejections[] = ['at' => $at, 'id' => $id];
    };
    foreach (['Tie One', 'Tie Two', 'Later Three'] as $index => $name) {
        $town = status(200, dataApi('POST', 'towns', townBody($name), $archivist), $name)['townId'];
        $db->get()->update(
            'towns',
            ['saved_at' => $tied + ($index === 2 ? 50 : 0)],
            [
                'id' => $town,
            ],
        );
        $archiveTowns[] = ['at' => $tied + ($index === 2 ? 50 : 0), 'id' => $town];
        for ($n = 0; $n < 4; $n++) {
            $reject($town, $tied * 1000 + ($n % 2) * 1000);
        }
    }
    usort($archiveTowns, fn($a, $b) => [$b['at'], $a['id']] <=> [$a['at'], $b['id']]);
    usort($archiveRejections, fn($a, $b) => [$a['at'], $a['id']] <=> [$b['at'], $b['id']]);
    // MySQL's session counters of rows read by index and table scans, sorting included.
    $rowsRead = fn() => $db->isMySql()
        ? array_sum(
            $db
                ->get()
                ->fetchAllKeyValue(
                    "SHOW SESSION STATUS WHERE Variable_name IN ('Handler_read_next','Handler_read_rnd_next')",
                ),
        )
        : 0;
    $exportArchive = function () use ($archivist, $rowsRead) {
        $before = $rowsRead();
        $export = status(200, dataApi('GET', 'account/export', null, $archivist), 'archive');
        return [$export, $rowsRead() - $before];
    };
    [$archive, $read] = $exportArchive();
    check(
        array_column($archive['towns'], 'townId') === array_column($archiveTowns, 'id') &&
            array_column($archive['refusedCloudSaves'], 'reason') ===
                array_map(fn($r) => 'ARCHIVE-' . $r['id'], $archiveRejections),
        'export pages towns and comparisons in order through tied timestamps',
    );
    // Twelve more comparisons cost MySQL a few reads apiece, not a scan of every remaining
    // comparison for each page (about 490 more rows read when each page sorted them all).
    foreach ($archiveTowns as $town) {
        for ($n = 0; $n < 4; $n++) {
            $reject($town['id'], $tied * 1000 + 500);
        }
    }
    usort($archiveRejections, fn($a, $b) => [$a['at'], $a['id']] <=> [$b['at'], $b['id']]);
    [$archive, $readMore] = $exportArchive();
    check(
        array_column($archive['refusedCloudSaves'], 'reason') ===
            array_map(fn($r) => 'ARCHIVE-' . $r['id'], $archiveRejections),
        'the larger export keeps its order',
    );
    check(
        $readMore - $read <= 48,
        'each exported comparison is read by its key, not sorted again for every page (' .
            ($readMore - $read) .
            ' more rows read)',
    );
    echo "Player data checks passed ($count assertions).\n";
} finally {
    cleanup();
}
