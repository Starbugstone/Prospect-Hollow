<?php
declare(strict_types=1);
require dirname(__DIR__) . '/vendor/autoload.php';
use App\{ApiError, SaveIntegrity, SaveService};
$_ENV['APP_SECRET'] = str_repeat('integrity-test-secret-', 3);

$rules = json_decode(
    file_get_contents(dirname(__DIR__) . '/content/save-rules.json'),
    true,
    64,
    JSON_THROW_ON_ERROR,
);
$validator = new SaveIntegrity();
$count = 0;
$now = 1780000000000;
function assertIntegrity(bool $ok, string $message): void
{
    global $count;
    $count++;
    if (!$ok) {
        throw new RuntimeException($message);
    }
}
function integrityObject(array $data): object
{
    return json_decode(json_encode($data, JSON_THROW_ON_ERROR), false, 64, JSON_THROW_ON_ERROR);
}
function integrityData(object $data): array
{
    return json_decode(json_encode($data, JSON_THROW_ON_ERROR), true, 64, JSON_THROW_ON_ERROR);
}
function integrityDenied(callable $operation, string $code, string $label): void
{
    try {
        $operation();
    } catch (ApiError $error) {
        assertIntegrity(
            $error->status === 422 && ($error->details['code'] ?? null) === $code,
            $label . ' gives recoverable ' . $code,
        );
        return;
    }
    throw new RuntimeException($label . ' was accepted');
}
function integrityUuid(int $n): string
{
    return '11111111-1111-4111-8111-' . str_pad((string) $n, 12, '0', STR_PAD_LEFT);
}
function integrityAction(int $n, string $kind, array $data): array
{
    return ['sequence' => $n, 'id' => integrityUuid($n + 1), 'kind' => $kind, 'data' => $data];
}
function integrityProfile(array $rules, int $now): object
{
    $profile = $rules['defaultProfile'];
    $profile['integrity'] = [
        'version' => 1,
        'epoch' => integrityUuid(1),
        'baseSequence' => 0,
        'actions' => [],
        'clientAt' => $now,
    ];
    return integrityObject($profile);
}
foreach (
    [
        ['version' => 1, 'base' => 5],
        ['version' => 2, 'bases' => [1 => 5, 2 => 10]],
        ['version' => 2, 'bases' => [0 => 5, 2 => 10]],
        ['version' => 2, 'bases' => [0 => 5, 1 => 5]],
        ['version' => 2, 'bases' => [0 => 5, 1 => 5, 2 => 0]],
        ['version' => 2, 'bases' => [0 => 5, 1 => 5, 2 => 10, 'future' => 20]],
    ]
    as $vipTerms
) {
    $incompleteVipRules = $rules;
    $incompleteVipRules['economy']['vipSpend'] = $vipTerms + [
        'depthRule' => 'highest-completed-normal-level',
    ];
    integrityDenied(
        fn() => (new SaveIntegrity($incompleteVipRules))->accept(
            integrityProfile($rules, $now),
            null,
            $now,
        ),
        'save_rules_unsupported',
        'an incomplete or invalid VIP base table safely refuses replay',
    );
}
$oldMoonRules = $rules;
unset($oldMoonRules['economy']['moonstones']);
integrityDenied(
    fn() => (new SaveIntegrity($oldMoonRules))->accept(integrityProfile($rules, $now), null, $now),
    'save_rules_unsupported',
    'old server catalog safely refuses the new resource contract',
);
$moonLegacy = integrityProfile($rules, $now);
$moonLegacy->schemaVersion = 2;
foreach (['moonstoneVersion', 'moonstones', 'moonstonesEarned', 'moonstoneProduction'] as $field) {
    unset($moonLegacy->town->$field);
}
$moonLegacy->town->buildings->ribbonLanding = 2;
$moonLegacy->town->buildings->moonstoneWorkshop = 3;
$moonLegacy->town->era = 'twin-hollows';
$badLegacyMoon = clone $moonLegacy;
$badLegacyMoon->town = clone $moonLegacy->town;
$badLegacyMoon->town->moonstones = -1;
integrityDenied(
    fn() => $validator->accept($badLegacyMoon, null, $now),
    'save_integrity_invalid',
    'old-schema uploads cannot bypass resource shape validation',
);
$moonBase = $validator->accept($moonLegacy, null, $now);
// A 1.2 client writes schema 4 and folds an era it does not know back to the frontier, and a
// schema 5 client ends at level 606 and a schema 6 client at The Quiet Signal: none may
// overwrite a schema 7 town, while each may still update a save in its own schema.
$newestSave = $validator->accept(integrityProfile($rules, $now), null, $now);
assertIntegrity($newestSave->schemaVersion === 7, 'the game writes schema 7');
foreach ([4, 5, 6] as $olderSchema) {
    $olderSave = integrityData($newestSave);
    $olderSave['schemaVersion'] = $olderSchema;
    integrityDenied(
        fn() => $validator->accept(integrityObject($olderSave), $newestSave, $now),
        'save_rules_unsupported',
        "a schema $olderSchema client cannot overwrite a schema 7 town",
    );
    assertIntegrity(
        $validator->accept(integrityObject($olderSave), null, $now)->schemaVersion === $olderSchema,
        "a schema $olderSchema save is still accepted on its own",
    );
}
$moonMigrated = integrityData($moonBase);
$moonMigrated['schemaVersion'] = 3;
$moonMigrated['town']['moonstoneVersion'] = 1;
$moonMigrated['town']['moonstones'] = 5;
$moonMigrated['town']['moonstonesEarned'] = 5;
$moonMigrated['town']['moonstoneProduction'] = ['progress' => 0, 'charge' => 0];
$moonAccepted = $validator->accept(integrityObject($moonMigrated), $moonBase, $now);
assertIntegrity($moonAccepted->town->moonstones === 5, 'old Moon levels migrate once');
assertIntegrity(
    $validator->accept($moonAccepted, $moonAccepted, $now)->town->moonstones === 5,
    'migration is idempotent',
);
$moonMint = integrityData($moonAccepted);
$moonMint['town']['moonstones']++;
$moonMint['town']['moonstonesEarned']++;
$moonMint['town']['completedRuns'] = 100;
integrityDenied(
    fn() => $validator->accept(integrityObject($moonMint), $moonAccepted, $now),
    'save_integrity_mismatch',
    'unreceipted moonstone minting',
);
$moonSale = integrityData($moonAccepted);
$moonSale['town']['moonstones'] = 3;
$moonSale['town']['coins'] += 500;
$moonSale['integrity']['actions'] = [integrityAction(1, 'moonstone-sell', ['amount' => 2])];
$moonSold = $validator->accept(integrityObject($moonSale), $moonAccepted, $now);
assertIntegrity(
    $moonSold->town->moonstones === 3 && $moonSold->town->moonstonesEarned === 5,
    'server replays sale at fixed exchange rate',
);
assertIntegrity(
    $moonSold->integrity->context->moneyBudget->lastCheck->newMintedCoins === 500,
    'moonstone sales enter money plausibility accounting',
);
$badSale = $moonSale;
$badSale['town']['coins']++;
integrityDenied(
    fn() => $validator->accept(integrityObject($badSale), $moonAccepted, $now),
    'save_integrity_mismatch',
    'inflated moonstone sale payout',
);
$oversell = integrityData($moonSold);
$oversell['town']['coins'] += 1000;
$oversell['integrity']['actions'] = [integrityAction(2, 'moonstone-sell', ['amount' => 4])];
integrityDenied(
    fn() => $validator->accept(integrityObject($oversell), $moonSold, $now),
    'save_integrity_mismatch',
    'moonstone oversell',
);
// The game never wrote a standalone spend; monuments pay inside landmark-buy.
$spend = integrityData($moonSold);
$spend['town']['moonstones'] = 2;
$spend['integrity']['actions'] = [
    integrityAction(2, 'moonstone-spend', ['amount' => 1, 'reason' => 'monument']),
];
integrityDenied(
    fn() => $validator->accept(integrityObject($spend), $moonSold, $now),
    'save_rules_unsupported',
    'standalone moonstone spend is not a receipt kind',
);
$moonRemigrate = integrityData($moonSold);
unset($moonRemigrate['town']['moonstoneVersion']);
integrityDenied(
    fn() => $validator->accept(integrityObject($moonRemigrate), $moonSold, $now),
    'save_integrity_invalid',
    'cannot delete migration marker to recredit spent stones',
);
$oldDevice = integrityData($moonBase);
integrityDenied(
    fn() => $validator->accept(integrityObject($oldDevice), $moonSold, $now),
    'save_rules_unsupported',
    'old client cannot erase a migrated balance',
);
$secondDevice = $moonMigrated;
integrityDenied(
    fn() => $validator->accept(integrityObject($secondDevice), $moonSold, $now),
    'save_integrity_mismatch',
    'stale device cannot recredit sold stones',
);
// A legacy client with an unfinished historical journal still normalizes its final
// building credit; production begins only with versioned new victories.
$before = integrityProfile($rules, $now);
$baseline = $validator->accept($before, null, $now);
assertIntegrity(
    $baseline->records instanceof stdClass && $baseline->continuousRecords instanceof stdClass,
    'sealed empty record maps retain JSON object shape',
);
foreach (
    ['buildings', 'buildingEras', 'buildingEraLevels', 'projects', 'events', 'lastCollections']
    as $key
) {
    assertIntegrity(
        $baseline->town->$key instanceof stdClass,
        'sealed town ' . $key . ' retains JSON object shape',
    );
}
assertIntegrity(
    is_array($baseline->powers) &&
        is_array($baseline->pendingChests) &&
        is_array($baseline->shopStock) &&
        is_array($baseline->integrity->actions),
    'sealed list fields retain JSON array shape',
);
$rawDownload = json_decode(SaveService::profile($baseline), false, 64, JSON_THROW_ON_ERROR);
assertIntegrity(
    $validator->accept($rawDownload, $baseline, $now)->town->coins === $baseline->town->coins,
    'untouched downloaded sealed profile passes upload structure and ordinary roundtrip',
);
assertIntegrity(
    array_diff_key(SaveIntegrity::receipt($baseline), [
        'checkpoint' => true,
        'moneyBudget' => true,
    ]) === [
        'version' => 1,
        'epoch' => integrityUuid(1),
        'ackSequence' => 0,
        'status' => 'baseline',
    ],
    'historical baseline is explicitly unverified',
);
assertIntegrity(
    SaveIntegrity::receipt($validator->accept($baseline, $baseline, $now))['status'] === 'tracked',
    'unchanged tracked checkpoint',
);
$legacy = integrityData($before);
unset($legacy['integrity']);
$legacy['town']['coins'] = 9000000;
assertIntegrity(
    !isset($validator->accept(integrityObject($legacy), null, $now)->integrity),
    'older local/cloud profiles retain migration compatibility',
);
$forged = integrityData($baseline);
$forged['town']['coins'] = 9000000;
integrityDenied(
    fn() => $validator->accept(integrityObject($forged), $baseline, $now),
    'save_integrity_mismatch',
    'direct coin injection',
);
$forged = integrityData($baseline);
$forged['powers'][0]['quantity'] = 1;
integrityDenied(
    fn() => $validator->accept(integrityObject($forged), $baseline, $now),
    'save_integrity_mismatch',
    'direct item injection',
);
$forged = integrityData($baseline);
$forged['town']['buildings']['well'] = 1;
integrityDenied(
    fn() => $validator->accept(integrityObject($forged), $baseline, $now),
    'save_integrity_mismatch',
    'direct level injection',
);
$forged = integrityData($baseline);
unset($forged['integrity']);
integrityDenied(
    fn() => $validator->accept(integrityObject($forged), $baseline, $now),
    'save_integrity_mismatch',
    'deleting journal is not a new migration',
);
$forged = integrityData($baseline);
$forged['integrity']['epoch'] = integrityUuid(999);
integrityDenied(
    fn() => $validator->accept(integrityObject($forged), $baseline, $now),
    'save_integrity_mismatch',
    'changing epoch is not a new migration',
);
$forged = integrityData($baseline);
$forged['town']['coins'] = 1.5;
integrityDenied(
    fn() => $validator->accept(integrityObject($forged), $baseline, $now),
    'save_integrity_invalid',
    'fractional currency',
);
$forged = integrityData($baseline);
$forged['town']['buildings']['well'] = $rules['buildings']['well']['maxLevel'] + 1;
integrityDenied(
    fn() => $validator->accept(integrityObject($forged), $baseline, $now),
    'save_integrity_invalid',
    'impossible current building stage',
);
$legacy = integrityData($baseline);
unset($legacy['town']['progressionVersion']);
$legacy['town']['buildings']['well'] = 5;
assertIntegrity(
    $validator->accept(integrityObject($legacy), null, $now)->town->buildings->well === 5,
    'legacy support tiers remain usable before normalized migration',
);
// Version 2 shortened Frontier's saloon, sheriff, bank, square and blacksmith to three stages.
$versionOne = integrityData($baseline);
$versionOne['town']['progressionVersion'] = 1;
$versionOne['town']['buildings']['saloon'] = 5;
assertIntegrity(
    $validator->accept(integrityObject($versionOne), null, $now)->town->buildings->saloon === 5,
    'version-1 five-level services remain usable before normalized migration',
);
$forged = integrityData($baseline);
$forged['town']['buildings']['saloon'] = 5;
integrityDenied(
    fn() => $validator->accept(integrityObject($forged), $baseline, $now),
    'save_integrity_invalid',
    'a fifth service stage in a version-2 town',
);
$forged = integrityData($baseline);
$forged['town']['buildings']['unreleased-plot'] = 1;
integrityDenied(
    fn() => $validator->accept(integrityObject($forged), $baseline, $now),
    'save_rules_unsupported',
    'unknown catalog data needs compatible rules',
);
integrityDenied(
    fn() => (new SaveIntegrity([]))->accept($before, null, $now),
    'save_rules_unsupported',
    'incomplete server catalog safely holds sync',
);
$purchase = integrityData($before);
$purchase['town']['buildings']['well'] = 1;
$purchase['town']['income']['at'] = $now;
$purchase['integrity']['actions'] = [
    integrityAction(1, 'building-buy', [
        'buildingId' => 'well',
        'expectedStage' => 0,
        'at' => $now,
    ]),
];
$bought = $validator->accept(integrityObject($purchase), $baseline, $now);
assertIntegrity(
    $bought->town->coins === 0 && SaveIntegrity::receipt($bought)['ackSequence'] === 1,
    'first actual building purchase is free and acknowledged',
);
assertIntegrity(
    SaveIntegrity::receipt($validator->accept(integrityObject($purchase), $bought, $now))[
        'ackSequence'
    ] === 1,
    'already acknowledged action cannot apply twice',
);
$forged = $purchase;
$forged['town']['coins'] = 100;
integrityDenied(
    fn() => $validator->accept(integrityObject($forged), $bought, $now),
    'save_integrity_mismatch',
    'repeated action cannot authorize new money',
);
$forged = integrityData($bought);
$forged['integrity']['actions'] = [integrityAction(3, 'power-spend', ['itemId' => 'tnt'])];
integrityDenied(
    fn() => $validator->accept(integrityObject($forged), $bought, $now),
    'save_integrity_invalid',
    'journal gaps are not new receipts',
);
$forged = integrityData($bought);
$forged['town']['income']['at'] = $now + 86400000;
integrityDenied(
    fn() => $validator->accept(integrityObject($forged), $bought, $now),
    'save_clock_mismatch',
    'future reserve checkpoint uses anchored server time',
);
$forged = integrityData($bought);
$forged['integrity']['clientAt'] = $now + 86400000;
$forged['town']['income']['at'] = $now + 86400000;
integrityDenied(
    fn() => $validator->accept(integrityObject($forged), $bought, $now),
    'save_clock_mismatch',
    'clientAt cannot reset established server time',
);
// The first upload was queued an hour before it reached the server (or came from a
// device an hour slow). Later progress at real server time must still sync.
$late = 3600000;
$delayed = integrityProfile($rules, $now - $late);
$delayedBaseline = $validator->accept($delayed, null, $now);
assertIntegrity(
    $delayedBaseline->integrity->context->clockOffset === 0,
    'a delayed or slow first upload stores no negative clock offset',
);
$current = integrityData($delayed);
$current['town']['buildings']['well'] = 1;
$current['town']['income']['at'] = $now + 60000;
$current['integrity']['clientAt'] = $now + 60000;
$current['integrity']['actions'] = [
    integrityAction(1, 'building-buy', [
        'buildingId' => 'well',
        'expectedStage' => 0,
        'at' => $now + 60000,
    ]),
];
assertIntegrity(
    SaveIntegrity::receipt(
        $validator->accept(integrityObject($current), $delayedBaseline, $now + 60000),
    )['ackSequence'] === 1,
    'progress at server time syncs after a delayed first upload',
);
// A town enrolled before this guard may have stored a negative offset; a correctly
// timed device, or the same device after its clock is fixed, recovers on its own.
$poisoned = integrityData($delayedBaseline);
$poisoned['integrity']['context']['clockOffset'] = -$late;
assertIntegrity(
    SaveIntegrity::receipt(
        $validator->accept(integrityObject($current), integrityObject($poisoned), $now + 60000),
    )['ackSequence'] === 1,
    'a stored negative offset no longer rejects a correctly timed device',
);
$ahead = $current;
$ahead['town']['income']['at'] = $now + 86400000;
integrityDenied(
    fn() => $validator->accept(integrityObject($ahead), integrityObject($poisoned), $now + 60000),
    'save_clock_mismatch',
    'ignoring a negative offset still rejects a clock ahead of the server',
);
$restored = $validator->accept($baseline, $bought, $now, true, [$baseline]);
assertIntegrity(
    $restored->town->buildings->well === 0,
    'an exact known historical state remains restorable',
);
$restored = $validator->accept($baseline, $bought, $now, true);
assertIntegrity(
    $restored->town->buildings->well === 0 &&
        SaveIntegrity::receipt($restored)['ackSequence'] === 0,
    'signed backup restores without retaining database history',
);
$rawRestored = json_decode(SaveService::profile($restored), false, 64, JSON_THROW_ON_ERROR);
assertIntegrity(
    $validator->accept($rawRestored, $restored, $now)->town->buildings->well === 0,
    'untouched signed restored backup passes upload structure and roundtrip',
);
$offline = $purchase;
$offline['integrity']['checkpoint'] = $baseline->integrity->checkpoint;
$continued = $validator->accept(integrityObject($offline), $bought, $now, true);
assertIntegrity(
    $continued->town->buildings->well === 1 &&
        SaveIntegrity::receipt($continued)['ackSequence'] === 1,
    'signed old checkpoint authenticates an offline action branch',
);
$forged = integrityData($baseline);
$token = $forged['integrity']['checkpoint'];
$forged['integrity']['checkpoint'] = ($token[0] === 'a' ? 'b' : 'a') . substr($token, 1);
integrityDenied(
    fn() => $validator->accept(integrityObject($forged), $bought, $now, true),
    'save_integrity_mismatch',
    'edited checkpoint cannot authenticate a restore',
);
$forged = integrityData($baseline);
$forged['town']['coins'] = 500;
integrityDenied(
    fn() => $validator->accept(integrityObject($forged), $bought, $now, true),
    'save_integrity_mismatch',
    'signed checkpoint does not authenticate changed snapshot totals',
);
$scoped = $validator->accept($before, null, $now, false, [], 'first-town');
$another = $validator->accept($before, null, $now, false, [], 'second-town');
integrityDenied(
    fn() => $validator->accept($scoped, $another, $now, true, [], 'second-town'),
    'save_integrity_mismatch',
    'checkpoint cannot move between cloud towns',
);
$malformed = [
    ['town', 'buildingEras', 'well', []],
    ['town', 'projects', 'well', []],
    ['town', 'forge', 'progress', []],
];
foreach ($malformed as [$top, $group, $key, $value]) {
    $bad = integrityData($baseline);
    $bad[$top][$group][$key] = $value;
    integrityDenied(
        fn() => $validator->accept(integrityObject($bad), $baseline, $now),
        'save_integrity_invalid',
        'malformed ' . $top . '.' . $group . '.' . $key,
    );
}
$bad = integrityData($baseline);
$bad['pendingChests'] = [
    ['id' => '1-score', 'runId' => 1, 'source' => 'score', 'levelId' => [], 'items' => 42],
];
$bad['issuedRun'] = $bad['settledRun'] = 1;
integrityDenied(
    fn() => $validator->accept(integrityObject($bad), $baseline, $now),
    'save_integrity_invalid',
    'malformed pending chest',
);
$bad = integrityData($baseline);
$bad['integrity']['actions'] = [
    integrityAction(1, 'building-buy', ['buildingId' => [], 'expectedStage' => 0, 'at' => $now]),
];
integrityDenied(
    fn() => $validator->accept(integrityObject($bad), $baseline, $now),
    'save_integrity_mismatch',
    'malformed command ID',
);
$bad = integrityData($baseline);
$bad['integrity']['actions'] = [
    integrityAction(1, 'reward-grant', [
        'reward' => ['id' => 'coins', 'kind' => 'coins', 'quantity' => 999999],
    ]),
];
integrityDenied(
    fn() => $validator->accept(integrityObject($bad), $baseline, $now),
    'save_rules_unsupported',
    'diagnostic arbitrary reward API is not a production source',
);
$bad = integrityData($baseline);
$bad['integrity']['version'] = 2;
integrityDenied(
    fn() => $validator->accept(integrityObject($bad), $baseline, $now),
    'save_integrity_unsupported',
    'future journal version holds sync until compatible',
);
foreach (
    [
        'lastCollections',
        'projects',
        'buildingEras',
        'buildingEraLevels',
        'forge',
        'income',
        'events',
    ]
    as $key
) {
    foreach ([null, 3, 'bad', true] as $value) {
        $bad = integrityData($baseline);
        $bad['town'][$key] = $value;
        integrityDenied(
            fn() => $validator->accept(integrityObject($bad), $baseline, $now),
            'save_integrity_invalid',
            'malformed town.' . $key . ' does not throw a server error',
        );
    }
}
foreach (
    [
        'pendingChests',
        'shopStock',
        'vipReceipts',
        'issuedRun',
        'settledRun',
        'builderHammers',
        'chestsWithoutBuilderHammer',
    ]
    as $key
) {
    $bad = integrityData($baseline);
    $bad[$key] = null;
    integrityDenied(
        fn() => $validator->accept(integrityObject($bad), $baseline, $now),
        'save_integrity_invalid',
        'null ' . $key . ' does not throw a server error',
    );
}
$midRun = integrityData($before);
$midRun['town']['buildings']['museum'] = 1;
$midRun['issuedRun'] = 1;
$midRun['records'][1] = ['score' => 100, 'stars' => 1];
$midRun['continuousRecords'][1] = ['coins' => 3, 'score' => 300];
$midRun['town']['coins'] = 3;
$midRun['integrity']['actions'] = [
    integrityAction(1, 'run-start', ['runId' => 1, 'mode' => 'continuous', 'levelId' => 1]),
    integrityAction(2, 'continuous', [
        'runId' => 1,
        'levelId' => 1,
        'jewels' => 30,
        'score' => 300,
    ]),
];
$midAnchor = $validator->accept(integrityObject($midRun), null, $now);
$continued = integrityData($midAnchor);
$continued['town']['coins'] = 5;
$continued['continuousRecords'][1] = ['coins' => 5, 'score' => 500];
$continued['integrity']['actions'] = [
    integrityAction(3, 'continuous', [
        'runId' => 1,
        'levelId' => 1,
        'jewels' => 50,
        'score' => 500,
    ]),
];
assertIntegrity(
    $validator->accept(integrityObject($continued), $midAnchor, $now)->town->coins === 5,
    'enrolling mid-continuous puzzle preserves already credited amounts and run context',
);
// Compact guest journals may contain only an open start. The museum is still
// required both at enrollment and for a context sealed by an older server.
$guest = integrityData($before);
$guest['issuedRun'] = 1;
$guest['integrity']['baseSequence'] = 200;
$guest['integrity']['actions'] = [
    integrityAction(201, 'run-start', ['runId' => 1, 'mode' => 'continuous', 'levelId' => 1]),
];
$noMuseum = $validator->accept(integrityObject($guest), null, $now);
assertIntegrity(
    !isset($noMuseum->integrity->context->run),
    'enrollment cannot open continuous play before the museum',
);
$sparse = $guest;
unset($sparse['town']['buildings']['museum']);
$sparse['records'][1] = ['score' => 100, 'stars' => 1];
error_clear_last();
$continuousGuest = $validator->accept(integrityObject($sparse), null, $now);
$sparse['integrity']['actions'][0]['data']['mode'] = 'normal';
$normalGuest = $validator->accept(integrityObject($sparse), null, $now);
assertIntegrity(
    error_get_last() === null &&
        !isset($continuousGuest->integrity->context->run) &&
        $normalGuest->integrity->context->run->replay === false,
    'enrollment treats a missing museum as unbuilt in both modes without warnings',
);
$legacy = integrityData($noMuseum);
$legacy['integrity']['context']['run'] = [
    'runId' => 1,
    'mode' => 'continuous',
    'levelId' => 1,
    'credited' => 0,
];
$rechecked = $validator->acceptOverride($noMuseum, integrityObject($legacy), $now, '');
assertIntegrity(
    !isset($rechecked->integrity->context->run),
    'rebuilding a previous context still requires the museum',
);
$claim = $legacy;
$claim['town']['coins'] = 25;
$claim['continuousRecords'][1] = ['coins' => 25, 'score' => 1000];
$claim['integrity']['actions'] = [
    integrityAction(202, 'continuous', [
        'runId' => 1,
        'levelId' => 1,
        'jewels' => 250,
        'score' => 1000,
    ]),
];
integrityDenied(
    fn() => $validator->accept(integrityObject($claim), integrityObject($legacy), $now),
    'save_integrity_mismatch',
    'an old continuous context without a museum cannot earn coins',
);
$wrongClock = integrityData($before);
$wrongClock['integrity']['clientAt'] = $now + 86400000;
$wrongAnchor = $validator->accept(integrityObject($wrongClock), null, $now);
$wrongPurchase = $purchase;
$wrongPurchase['town']['income']['at'] = $now + 86400000;
$wrongPurchase['integrity']['actions'][0]['data']['at'] = $now + 86400000;
assertIntegrity(
    $validator->accept(integrityObject($wrongPurchase), $wrongAnchor, $now)->town->buildings
        ->well === 1,
    'stable wrong-clock device uses its original server-time offset',
);
$large = integrityData($before);
$large['extra'] = str_repeat('x', 1048576 - strlen(json_encode($large)) - 300);
assertIntegrity(
    strlen(json_encode($large)) < 1048576,
    'large input fixture starts below existing save limit',
);
try {
    $validator->accept(integrityObject($large), null, $now);
    throw new RuntimeException('sealed snapshot exceeded its size limit');
} catch (ApiError $error) {
    assertIntegrity(
        $error->status === 413,
        'added recovery checkpoint respects final save size limit',
    );
}
$historical = integrityData($before);
unset($historical['integrity']);
$historical['town']['coins'] = 100;
$historical['powers'][0]['quantity'] = 7;
$historical['builderHammers'] = 8;
$migrated = $historical;
$migrated['powers'][0]['quantity'] = 3;
$migrated['town']['coins'] = 140;
$migrated['integrity'] = [
    'version' => 1,
    'epoch' => integrityUuid(777),
    'baseSequence' => 0,
    'actions' => [],
    'clientAt' => $now,
];
assertIntegrity(
    $validator->accept(integrityObject($migrated), $baseline, $now, true, [
        integrityObject($historical),
    ])->town->coins === 140,
    'known legacy bonus overflow converts once during verified historical recovery; hammers past the cap stay',
);
$historical = integrityData($before);
unset($historical['integrity'], $historical['town']['progressionVersion']);
$historical['town']['coins'] = 100;
$historical['town']['buildings']['well'] = 3;
$historical['town']['projects']['well'] = [
    'id' => 'well',
    'stage' => 4,
    'required' => 1,
    'wins' => 0,
];
$migrated = $historical;
$migrated['town']['projects'] = [];
$migrated['town']['progressionVersion'] = 1;
$migrated['town']['coins'] = 100 + $rules['buildings']['well']['legacyUpgradeCosts'][3];
$migrated['integrity'] = [
    'version' => 1,
    'epoch' => integrityUuid(778),
    'baseSequence' => 0,
    'actions' => [],
    'clientAt' => $now,
];
assertIntegrity(
    $validator->accept(integrityObject($migrated), $baseline, $now, true, [
        integrityObject($historical),
    ])->town->coins === $migrated['town']['coins'],
    'known already paid redundant legacy stage refunds once during recovery',
);
$historical = integrityData($before);
unset($historical['integrity']);
$historical['town']['progressionVersion'] = 1;
$historical['town']['coins'] = 100;
$historical['town']['buildings']['saloon'] = 4;
$historical['town']['projects']['saloon'] = [
    'id' => 'saloon',
    'stage' => 5,
    'required' => 1,
    'wins' => 0,
];
$migrated = $historical;
$migrated['town']['buildings']['saloon'] = 3;
$migrated['town']['projects'] = [];
$migrated['town']['progressionVersion'] = 2;
$migrated['town']['coins'] = 100 + $rules['buildings']['saloon']['legacyUpgradeCosts'][4];
$migrated['integrity'] = [
    'version' => 1,
    'epoch' => integrityUuid(779),
    'baseSequence' => 0,
    'actions' => [],
    'clientAt' => $now,
];
assertIntegrity(
    $validator->accept(integrityObject($migrated), $baseline, $now, true, [
        integrityObject($historical),
    ])->town->coins === $migrated['town']['coins'],
    'a paid fifth service stage from version 1 refunds once during recovery',
);
$extended = $rules;
// The last playable era: an era still being built is in the catalog but not enabled.
$playableEras = array_values(
    array_filter(
        $rules['eraOrder'],
        static fn(string $era): bool => $rules['eras'][$era]['enabled'],
    ),
);
$lastEra = $playableEras[count($playableEras) - 1];
$extended['eraOrder'] = array_merge(
    array_slice($rules['eraOrder'], 0, array_search($lastEra, $rules['eraOrder'], true) + 1),
    ['orbital'],
);
$extended['eras']['orbital'] = $rules['eras'][$lastEra];
$extendedValidator = new SaveIntegrity($extended);
$future = integrityData($before);
$future['town']['era'] = $lastEra;
foreach ($rules['buildings'] as $id => $definition) {
    $future['town']['buildings'][$id] = $definition['maxLevel'];
    $future['town']['buildingEras'][$id] = $lastEra;
    $future['town']['buildingEraLevels'][$id] = $rules['eraBuildingLevels'];
}
$futureAnchor = $extendedValidator->accept(integrityObject($future), null, $now);
$next = $future;
$next['town']['era'] = 'orbital';
$next['integrity']['actions'] = [
    integrityAction(1, 'era-advance', ['expectedEra' => $lastEra, 'at' => $now]),
];
assertIntegrity(
    $extendedValidator->accept(integrityObject($next), $futureAnchor, $now)->town->era ===
        'orbital',
    'server era lifecycle extends from one authoritative catalog without a hardcoded chronological list',
);
// An era with a `modernizes` list leaves its other buildings in their earlier finish.
$modernizes = $rules['eras'][$lastEra]['modernizes'] ?? null;
$previousEra = $playableEras[count($playableEras) - 2];
assertIntegrity(
    is_array($modernizes) && in_array('square', $modernizes, true),
    'the latest era lists the landmarks it modernizes',
);
$kept = $future;
foreach ($rules['buildings'] as $id => $definition) {
    if ($definition['introducedEra'] !== $lastEra && !in_array($id, $modernizes, true)) {
        $kept['town']['buildingEras'][$id] = $previousEra;
    }
}
assertIntegrity(
    $validator->eraComplete($kept['town']),
    'buildings an era leaves alone count as finished in their earlier finish',
);
// Decorative resource sites never enter the required building completion contract.
foreach (['moonstone-garden', 'moonrock-court'] as $site) {
    $monumentTown = $kept['town'];
    unset($monumentTown['personalisation']['areas'][$site]);
    assertIntegrity(
        $validator->eraComplete($monumentTown),
        'empty resource monument never gates completion',
    );
    $area = array_values(
        array_filter(
            App\TownPersonalisation::catalog()['areas'],
            fn($area) => $area['id'] === $site,
        ),
    )[0];
    $monumentTown['personalisation']['areas'][$site] = [$area['choices'][0]];
    $monumentTown['personalisation']['areaLevels'][$site] = 1;
    $monumentTown['personalisation']['construction'][$site] = ['level' => 1, 'wins' => 0];
    assertIntegrity(
        $validator->eraComplete($monumentTown),
        'unfinished resource monument never gates completion',
    );
}
// A new optional Moon building must not undo completion in an existing save.
$legacyPad = $kept;
unset(
    $legacyPad['town']['buildings']['saucerPad'],
    $legacyPad['town']['buildingEras']['saucerPad'],
    $legacyPad['town']['buildingEraLevels']['saucerPad'],
);
$legacyPad['town']['coins'] = 100000;
$legacyPad['shopStock'] = array_map(
    fn(string $id): array => ['id' => $id, 'sold' => false],
    array_slice(
        $rules['powers'],
        0,
        $rules['shop']['slotsByStage'][$legacyPad['town']['buildings']['shop']],
    ),
);
assertIntegrity(
    $rules['buildings']['saucerPad']['requiredForEraCompletion'] === false &&
        $validator->eraComplete($legacyPad['town']),
    'the optional Saucer Pad preserves completed Twin Hollows saves',
);
$padAnchor = $validator->accept(integrityObject($legacyPad), null, $now);
assertIntegrity(
    ($padAnchor->town->buildings->saucerPad ?? 0) === 0,
    'older saves keep the new optional Saucer Pad unbuilt',
);
$padPurchase = integrityData($padAnchor);
$padPurchase['town']['buildings']['saucerPad'] = 0;
$padPurchase['town']['buildingEras']['saucerPad'] = 'frontier';
$padPurchase['town']['buildingEraLevels']['saucerPad'] = 0;
$padPurchase['town']['coins'] -= $rules['buildings']['saucerPad']['upgrades'][0]['cost'];
$padPurchase['town']['projects']['saucerPad'] = [
    'id' => 'saucerPad',
    'stage' => 1,
    'wins' => 0,
    'required' => 1,
];
$padPurchase['town']['income']['at'] = $now;
$padPurchase['integrity']['actions'] = [
    integrityAction(1, 'building-buy', [
        'buildingId' => 'saucerPad',
        'expectedStage' => 0,
        'at' => $now,
    ]),
];
$padStarted = $validator->accept(integrityObject($padPurchase), $padAnchor, $now);
assertIntegrity(
    $padStarted->town->projects->saucerPad->required === 1 &&
        SaveIntegrity::receipt($padStarted)['ackSequence'] === 1 &&
        $validator->eraComplete(integrityData($padStarted)['town']),
    'the shared server purchase lifecycle accepts the Saucer Pad without gating completion',
);
$unfinished = $kept;
$unfinished['town']['buildingEras']['square'] = $previousEra;
assertIntegrity(
    !$validator->eraComplete($unfinished['town']),
    'a listed landmark still needs the new era modernization',
);
$incomplete = $extended;
unset($incomplete['eras']['orbital']['buildingOffers']);
integrityDenied(
    fn() => (new SaveIntegrity($incomplete))->accept(integrityObject($next), null, $now),
    'save_rules_unsupported',
    'incomplete future era definition safely holds sync',
);
$forged = integrityData($baseline);
$forged['integrity']['epoch'] = integrityUuid(999);
$forged['town']['coins'] = 123456;
integrityDenied(
    fn() => $validator->accept(integrityObject($forged), $bought, $now, true, [$baseline]),
    'save_integrity_mismatch',
    'resolve cannot introduce invented historical money',
);

// Receipts journaled before unlimited production keep their capped replay, so pending
// offline play and strict restores of older histories are not rewritten.
$capped = json_decode(
    file_get_contents(__DIR__ . '/fixtures/integrity-flows-capped-production.json'),
    false,
    64,
    JSON_THROW_ON_ERROR,
);
foreach ($capped->fixtures as $fixture) {
    $starting = $validator->accept(
        $fixture->before,
        null,
        $fixture->baselineServerNow ?? $fixture->serverNow,
    );
    try {
        $result = $validator->accept($fixture->after, $starting, $fixture->serverNow);
    } catch (ApiError $error) {
        throw new RuntimeException(
            'capped ' . $fixture->name . ': ' . json_encode($error->details),
            0,
            $error,
        );
    }
    assertIntegrity(
        SaveIntegrity::receipt($result)['status'] === 'tracked',
        $fixture->name . ' replays with capped production',
    );
}
$stamped = integrityData($capped->fixtures[0]->after);
foreach ($stamped['integrity']['actions'] as &$action) {
    if ($action['kind'] === 'victory') {
        $action['data']['production'] = 3;
        break;
    }
}
unset($action);
try {
    $validator->accept(
        integrityObject($stamped),
        $validator->accept($capped->fixtures[0]->before, null, $capped->fixtures[0]->serverNow),
        $capped->fixtures[0]->serverNow,
    );
    assertIntegrity(false, 'an unknown production version is refused');
} catch (ApiError $error) {
    assertIntegrity(
        ($error->details['field'] ?? null) === 'victory.production',
        'an unknown production version is refused',
    );
}

$fixturesPath = __DIR__ . '/fixtures/integrity-flows.json';
if (!is_file($fixturesPath)) {
    throw new RuntimeException(
        'Generate frontend integrity parity fixtures before checking this release.',
    );
}
$fixtures = json_decode(file_get_contents($fixturesPath), false, 64, JSON_THROW_ON_ERROR);
require __DIR__ . '/fixtures/museum-replay.php';
$end = $rules['levelCount'];
$replay = museumReplay($fixtures->fixtures[0], $end);
$anchor = $validator->accept($replay->before, null, $now);
$paid = $validator->accept($replay->after, $anchor, $now);
assertIntegrity(
    $paid->town->projects->museum->wins === 1 &&
        $paid->records->{'1'}->bestTimeMs === 5000 &&
        $paid->town->coins === $fixtures->fixtures[0]->after->town->coins,
    'an exhausted campaign can finish museum work with the usual replay rewards',
);
$unbought = museumReplay($fixtures->fixtures[0], $end);
unset($unbought->before->town->projects->museum, $unbought->after->town->projects->museum);
$unbuilt = $validator->accept($unbought->before, null, $now);
$validator->accept($unbought->after, $unbuilt, $now);
$start = integrityData($replay->before);
$start['issuedRun'] = 1;
$start['integrity']['actions'] = [integrityData($replay->after->integrity->actions[0])];
$continuous = $start;
$continuous['integrity']['actions'][0]['data']['mode'] = 'continuous';
integrityDenied(
    fn() => $validator->accept(integrityObject($continuous), $anchor, $now),
    'save_integrity_mismatch',
    'even after exhaustion continuous play needs the museum',
);
$early = museumReplay($fixtures->fixtures[0], min($rules['campaignEnds']) - 1);
$earlyAnchor = $validator->accept($early->before, null, $now);
$early->after->integrity->clientBuild = 'old+010203040506';
integrityDenied(
    fn() => $validator->accept($early->after, $earlyAnchor, $now),
    'save_integrity_mismatch',
    'claiming a different build cannot open a replay one level early',
);
$early->after->integrity->actions[0]->data->levelId = null;
integrityDenied(
    fn() => $validator->accept($early->after, $earlyAnchor, $now),
    'save_integrity_mismatch',
    'a legacy start without a level cannot authorize an early replay victory',
);

// The server adds levels between the accepted start and the victory, or before
// either receipt arrives. A current client still has to play the new level first.
$future = $rules;
foreach ([$end + 1, $end + 2] as $id) {
    $future['levels'][$id] = [...$rules['levels'][1], 'id' => $id];
}
$future['levelCount'] = $end + 2;
$future['campaignEnds'][] = $future['levelCount'];
$future['contentDigest'] = hash('sha256', 'extended campaign');
$extendedCampaign = new SaveIntegrity($future);
$currentBuild = 'next+' . substr($future['contentDigest'], 0, 12);
$oldBuild = 'old+' . substr($rules['contentDigest'], 0, 12);
$queued = integrityData($replay->after);
$queued['integrity']['clientBuild'] = $currentBuild;
integrityDenied(
    fn() => $extendedCampaign->accept(integrityObject($queued), $anchor, $now),
    'save_integrity_mismatch',
    'a current build with a new level left must wait',
);
$gap = museumReplay($fixtures->fixtures[0], $end);
foreach ([$gap->before, $gap->after] as $profile) {
    unset($profile->records->{'2'});
    $profile->records->{(string) ($end + 1)} = (object) ['stars' => 1, 'score' => 0];
}
$gap->after->integrity->clientBuild = $oldBuild;
$gapAnchor = $extendedCampaign->accept($gap->before, null, $now);
integrityDenied(
    fn() => $extendedCampaign->accept($gap->after, $gapAnchor, $now),
    'save_integrity_mismatch',
    'the count alone cannot cover a gap before a previous campaign end',
);
$open = $validator->accept(integrityObject($start), $anchor, $now);
$finish = $queued;
array_shift($finish['integrity']['actions']);
$finish['integrity']['baseSequence'] = 1;
$finish['integrity']['checkpoint'] = $open->integrity->checkpoint;
$extendedCampaign->accept(integrityObject($finish), $open, $now);
// The same when another save reached the cloud first, and the win joins that one.
$joined = $extendedCampaign->carryWins($open, integrityObject($finish)->integrity, $now, '');
assertIntegrity(
    $joined['wins'] === ['added'] &&
        $joined['profile']->town->completedRuns === $open->town->completedRuns + 1,
    'a replay the server let start still pays when it joins a newer save',
);
// That start is good for one win: in one journal, in a second one, and after an ordinary upload.
$twice = $finish;
$twice['integrity']['actions'] = array_values(
    array_filter($twice['integrity']['actions'], fn($action) => $action['kind'] === 'victory'),
);
$once = count($twice['integrity']['actions']);
assertIntegrity($once === 1, 'the fixture finishes one run');
$other = $twice['integrity']['actions'][0];
$other['id'] = integrityUuid(9001);
$forged = $twice;
$forged['integrity']['actions'] = [['sequence' => 2] + $other];
$other['sequence'] = 3;
$twice['integrity']['actions'][0]['sequence'] = 2;
$twice['integrity']['actions'][] = $other;
$pair = $extendedCampaign->carryWins($open, integrityObject($twice)->integrity, $now, '');
assertIntegrity($pair['wins'] === ['added', 'refused'], 'one start does not finish twice');
$uploaded = $extendedCampaign->accept(integrityObject($finish), $open, $now);
foreach (['a carried' => $joined['profile'], 'an uploaded' => $uploaded] as $name => $save) {
    $again = $extendedCampaign->carryWins($save, integrityObject($forged)->integrity, $now, '');
    assertIntegrity(
        $again['wins'] !== ['added'] &&
            ($again['profile'] ?? $save)->town->completedRuns === $save->town->completedRuns &&
            ($again['profile'] ?? $save)->town->coins === $save->town->coins,
        'the start of ' . $name . ' win does not pay another one',
    );
}
// Nor once the list forgot that win: both devices completed the same new levels since, and the
// first completions of this one make room for themselves.
$long = $rules;
foreach (range($end + 1, $end + 33) as $id) {
    $long['levels'][$id] = [...$rules['levels'][1], 'id' => $id];
}
$long['levelCount'] = $end + 33;
$long['campaignEnds'][] = $long['levelCount'];
$long['contentDigest'] = $future['contentDigest'];
$longCampaign = new SaveIntegrity($long);
$newLevels = function (int $firstId) use ($forged, $end): array {
    $win = $forged['integrity']['actions'][0];
    return array_map(
        fn($n) => [
            'sequence' => $n + 1,
            'id' => integrityUuid($firstId + $n),
            'data' =>
                ['runId' => $win['data']['runId'] + $n, 'levelId' => $end + $n] + $win['data'],
        ] + $win,
        range(1, 32),
    );
};
$crowd = $forged;
$crowd['integrity']['actions'] = $newLevels(9100);
$crowded = $longCampaign->carryWins(
    $joined['profile'],
    integrityObject($crowd)->integrity,
    $now,
    '',
);
assertIntegrity($crowded['wins'] === array_fill(0, 32, 'added'), 'another device plays on');
$last = ['sequence' => 34, 'id' => integrityUuid(9300)] + $forged['integrity']['actions'][0];
$crowd['integrity']['actions'] = [...$newLevels(9200), $last];
$reused = $longCampaign->carryWins(
    $crowded['profile'],
    integrityObject($crowd)->integrity,
    $now,
    '',
);
assertIntegrity(
    $reused['wins'] === array_fill(0, 33, 'best') &&
        $reused['profile']->town->completedRuns === $crowded['profile']->town->completedRuns &&
        $reused['profile']->town->coins === $crowded['profile']->town->coins,
    'a start whose win the list forgot does not pay another one',
);
$unasked = $finish;
$unasked['integrity']['actions'][0]['data']['runId']++;
assertIntegrity(
    $extendedCampaign->carryWins($open, integrityObject($unasked)->integrity, $now, '')[
        'wins'
    ] !== ['added'],
    'another run is not the one that was let start',
);
foreach (['upload', 'start'] as $stamp) {
    $offline = $queued;
    if ($stamp === 'upload') {
        $offline['integrity']['clientBuild'] = $oldBuild;
    } else {
        $offline['integrity']['actions'][0]['data']['clientBuild'] = $oldBuild;
    }
    $kept = $extendedCampaign->reconcile(integrityObject($offline), $anchor, $now);
    assertIntegrity(
        !$extendedCampaign->findings() && $kept->town->projects->museum->wins === 1,
        'a replay queued by a previous release survives an extension (' . $stamp . ')',
    );
}
// Another device has cleared one new level since the old device last synced.
$ahead = museumReplay($fixtures->fixtures[0], $end + 1);
$aheadAnchor = $extendedCampaign->accept($ahead->before, null, $now);
$ahead->after->integrity->clientBuild = $currentBuild;
integrityDenied(
    fn() => $extendedCampaign->accept($ahead->after, $aheadAnchor, $now),
    'save_integrity_mismatch',
    'current rules still require every new level even past a previous end',
);
$ahead->after->integrity->clientBuild = $oldBuild;
$kept = $extendedCampaign->reconcile($ahead->after, $aheadAnchor, $now);
assertIntegrity(
    !$extendedCampaign->findings() && $kept->town->projects->museum->wins === 1,
    'an older build can replay after another device starts a new chapter',
);
$continuous['integrity']['clientBuild'] = $oldBuild;
integrityDenied(
    fn() => $extendedCampaign->accept(integrityObject($continuous), $anchor, $now),
    'save_integrity_mismatch',
    'a different build cannot bypass the continuous play gate',
);
foreach ($fixtures->fixtures as $fixture) {
    $clock = $fixture->serverNow;
    $starting = $validator->accept($fixture->before, null, $fixture->baselineServerNow ?? $clock);
    try {
        $result = $validator->accept($fixture->after, $starting, $clock);
    } catch (ApiError $error) {
        throw new RuntimeException(
            $fixture->name . ': ' . $error->getMessage() . ' ' . json_encode($error->details),
            0,
            $error,
        );
    }
    assertIntegrity(
        SaveIntegrity::receipt($result)['status'] === 'tracked',
        $fixture->name . ' follows actual frontend rules',
    );
    if ($fixture->name === 'continuous honours grow beyond the coin allowance without a victory') {
        foreach (
            [
                'unknown version' => ['version' => 99],
                'unknown gem' => ['gems' => ['diamond' => 1]],
                'unknown fusion' => ['fusions' => ['bomb+invented' => 1]],
                'more gems than jewels' => ['gems' => ['ruby' => 2601]],
                'negative count' => ['gems' => ['ruby' => -1]],
                'fractional count' => ['gems' => ['ruby' => 1.5]],
                'nested count' => ['gems' => ['ruby' => ['bad']]],
                'invented mine element' => ['mine' => ['invented' => 1]],
                'too many authored pieces' => ['mine' => ['relics' => 3]],
                'regressing claim' => ['gems' => ['ruby' => 599]],
            ]
            as $label => $patch
        ) {
            $badClaim = integrityData($fixture->after);
            $last = array_key_last($badClaim['integrity']['actions']);
            $badClaim['integrity']['actions'][$last]['data']['honours'] = array_replace(
                $badClaim['integrity']['actions'][$last]['data']['honours'],
                $patch,
            );
            integrityDenied(
                fn() => $validator->accept(integrityObject($badClaim), $starting, $clock),
                'save_integrity_mismatch',
                'continuous claim rejects ' . $label,
            );
        }
        // A bomb or line blast can break an authored obstacle on a gemless tile, so the
        // mine tally may lead the jewel count: only its per-element authored count bounds it.
        $mineFirst = function (array $mine) use ($fixture) {
            $flow = integrityData($fixture->after);
            $actions = $flow['integrity']['actions'];
            $early = [
                'runId' => $actions[1]['data']['runId'],
                'levelId' => $actions[1]['data']['levelId'],
                'jewels' => 0,
                'score' => 0,
                'at' => $actions[1]['data']['at'],
                'honours' => ['version' => 1, 'gems' => [], 'fusions' => [], 'mine' => $mine],
            ];
            array_splice($actions, 1, 0, [integrityAction(2, 'continuous', $early)]);
            foreach ($actions as $index => &$action) {
                $action['sequence'] = $index + 1;
                $action['id'] = integrityUuid(9100 + $index);
            }
            $flow['integrity']['actions'] = $actions;
            return integrityObject($flow);
        };
        $gateFirst = $validator->accept($mineFirst(['relics' => 1]), $starting, $clock);
        assertIntegrity(
            SaveIntegrity::receipt($gateFirst)['status'] === 'tracked' &&
                $gateFirst->integrity->context->honours == $result->integrity->context->honours,
            'an obstacle broken before any jewel keeps its continuous mine tally',
        );
        integrityDenied(
            fn() => $validator->accept($mineFirst(['relics' => 3]), $starting, $clock),
            'save_integrity_mismatch',
            'a zero-jewel mine tally above the authored count',
        );
        $enrolled = $validator->accept($fixture->after, null, $clock);
        $continued = integrityData($enrolled);
        // Enrollment captures the cumulative claim. Repeating it at a fresh
        // sequence must not turn the uploaded baseline into a second collection.
        $claim = integrityData($fixture->after)['integrity']['actions'];
        $last = end($claim);
        $last['sequence'] = SaveIntegrity::receipt($enrolled)['ackSequence'] + 1;
        $last['id'] = integrityUuid(9000);
        $continued['integrity']['actions'] = [$last];
        $same = $validator->accept(integrityObject($continued), $enrolled, $clock);
        assertIntegrity(
            $same->integrity->context->honours == $enrolled->integrity->context->honours,
            'mid-visit enrollment does not recredit a cumulative continuous claim',
        );
    }
    if (
        str_starts_with($fixture->name, 'legacy moonstone') ||
        str_starts_with($fixture->name, 'pending legacy moonstone')
    ) {
        $recovery = integrityData($fixture->after);
        $recovery['integrity']['checkpoint'] = $starting->integrity->checkpoint;
        $restored = $validator->accept(integrityObject($recovery), $starting, $clock, true);
        assertIntegrity(
            $restored->town->moonstoneProduction == $result->town->moonstoneProduction,
            'signed v1 checkpoint replays legacy receipts before migrating stock',
        );
        integrityDenied(
            fn() => $validator->accept($fixture->before, $result, $clock),
            'save_rules_unsupported',
            'schema-3 client cannot overwrite stored production',
        );
    }
    $forged = integrityData($fixture->after);
    $forged['town']['coins']++;
    integrityDenied(
        fn() => $validator->accept(integrityObject($forged), $starting, $clock),
        'save_integrity_mismatch',
        $fixture->name . ' cannot hide an extra coin in a legitimate batch',
    );
    if ($fixture->name === 'unlimited workshop and forge production with partial TNT collection') {
        assertIntegrity(
            $result->town->moonstoneProduction->stored === 36 &&
                $result->town->moonstoneProduction->progress === 2 &&
                $result->continuousRecords->{'1'}->moonstoneGems === 900,
            'workshop stock exceeds ten batches and continuous gems keep advancing it',
        );
        assertIntegrity(
            $result->town->forge->charge === 15 && $result->town->forge->progress === 1,
            'forge accumulates seventeen cycles, collects two and keeps partial progress',
        );
        assertIntegrity(
            $result->integrity->context->honours->forge === 2,
            'forge honour counts the two TNT actually collected',
        );
        $retry = $validator->accept($fixture->after, $result, $clock);
        assertIntegrity(
            $retry->town->forge == $result->town->forge &&
                $retry->integrity->context->honours->forge === 2,
            'retry cannot collect stored TNT or credit the forge honour twice',
        );
        $fakeForge = integrityData($fixture->after);
        $fakeForge['town']['forge']['charge']++;
        integrityDenied(
            fn() => $validator->accept(integrityObject($fakeForge), $starting, $clock),
            'save_integrity_mismatch',
            'unlimited forge stock still requires production receipts',
        );
    }
    if (str_contains($fixture->name, 'moonstone') || str_contains($fixture->name, 'workshop')) {
        $fakeStock = integrityData($fixture->after);
        $fakeStock['town']['moonstoneProduction']['stored']++;
        integrityDenied(
            fn() => $validator->accept(integrityObject($fakeStock), $starting, $clock),
            'save_integrity_mismatch',
            'every stored stone still requires production receipts',
        );
        $overCollect = integrityData($fixture->after);
        foreach ($overCollect['integrity']['actions'] as &$action) {
            if ($action['kind'] === 'moonstone-collect') {
                $action['data']['amount'] = 999;
            }
        }
        unset($action);
        if ($overCollect !== integrityData($fixture->after)) {
            integrityDenied(
                fn() => $validator->accept(integrityObject($overCollect), $starting, $clock),
                'save_integrity_mismatch',
                'collection cannot exceed stored stock',
            );
        }
        $extra = integrityData($fixture->after);
        $extra['town']['moonstoneProduction']['progress'] =
            ($extra['town']['moonstoneProduction']['progress'] + 1) % 3;
        integrityDenied(
            fn() => $validator->accept(integrityObject($extra), $starting, $clock),
            'save_integrity_mismatch',
            'unreceipted workshop progress',
        );
        $retry = $validator->accept($fixture->after, $result, $clock);
        assertIntegrity(
            $retry->town->moonstones === $result->town->moonstones,
            'workshop retry cannot credit twice',
        );
    }
    if (
        str_starts_with($fixture->name, 'continuous moonstone') ||
        str_starts_with($fixture->name, 'continuous full workshop')
    ) {
        $fake = integrityData($fixture->after);
        $fake['continuousRecords'][1]['moonstoneGems'] = 901;
        integrityDenied(
            fn() => $validator->accept(integrityObject($fake), $starting, $clock),
            'save_integrity_invalid',
            'continuous allowance cannot exceed 900 gems',
        );
        $fake['continuousRecords'][1]['moonstoneGems'] = 0;
        integrityDenied(
            fn() => $validator->accept(integrityObject($fake), $starting, $clock),
            'save_integrity_mismatch',
            'continuous allowance cannot be refreshed',
        );
    }
    if (str_starts_with($fixture->name, 'optional landmark ')) {
        if (str_contains($fixture->name, 'version-2 foundation')) {
            $purchases = [];
            foreach ($fixture->after->integrity->actions as $action) {
                if ($action->kind === 'landmark-buy') {
                    $purchases[] = $action->data->purchases[0];
                }
            }
            assertIntegrity(
                array_column($purchases, 'price') === [60, 30, 40, 50, 60] &&
                    array_column($purchases, 'monumentVersion') === [2, 3, 3, 3, 3],
                'old outbox terms and current purchases replay together without a refund',
            );
            $wrongVersion = integrityData($fixture->after);
            foreach ($wrongVersion['integrity']['actions'] as &$action) {
                if ($action['kind'] === 'landmark-buy') {
                    $action['data']['purchases'][0]['monumentVersion'] = 3;
                    break;
                }
            }
            unset($action);
            integrityDenied(
                fn() => $validator->accept(integrityObject($wrongVersion), $starting, $clock),
                'save_integrity_mismatch',
                'old prices require their historical version',
            );
        }
        if (
            str_contains($fixture->name, 'moonstone-garden') ||
            str_contains($fixture->name, 'moonrock-court')
        ) {
            $freeStones = integrityData($fixture->after);
            $freeStones['town']['moonstones']++;
            integrityDenied(
                fn() => $validator->accept(integrityObject($freeStones), $starting, $clock),
                'save_integrity_mismatch',
                'moonstone monument cannot retain its resource payment',
            );
            foreach (['price' => 1, 'currency' => 'coins'] as $field => $forged) {
                $fake = integrityData($fixture->after);
                foreach ($fake['integrity']['actions'] as &$action) {
                    if ($action['kind'] === 'landmark-buy') {
                        $action['data']['purchases'][0][$field] = $forged;
                    }
                }
                unset($action);
                integrityDenied(
                    fn() => $validator->accept(integrityObject($fake), $starting, $clock),
                    'save_integrity_mismatch',
                    'moonstone monument rejects forged receipt ' . $field,
                );
            }
        }

        $free = integrityData($fixture->after);
        $free['town']['coins'] = $fixture->before->town->coins;
        integrityDenied(
            fn() => $validator->accept(integrityObject($free), $starting, $clock),
            'save_integrity_mismatch',
            'landmark ownership cannot keep the purchase money',
        );
        $unpaid = integrityData($fixture->after);
        $unpaid['integrity']['actions'] = [];
        $unpaid['town']['coins'] = $fixture->before->town->coins;
        integrityDenied(
            fn() => $validator->accept(integrityObject($unpaid), $starting, $clock),
            'save_integrity_mismatch',
            'cosmetic edits cannot forge landmark ownership',
        );
        $retry = $validator->accept($fixture->after, $result, $clock);
        assertIntegrity(
            $retry->town->coins === $result->town->coins,
            'lost-response retry never charges twice',
        );
    }
    if ($fixture->name === 'finishing the last starter-project building grants a builder hammer') {
        // A receipt from a client before the reward carries no flag: no hammer is granted.
        $legacy = integrityData($fixture->after);
        unset($legacy['integrity']['actions'][0]['data']['projectRewards']);
        $legacy['builderHammers'] = $fixture->before->builderHammers;
        assertIntegrity(
            $validator->accept(integrityObject($legacy), $starting, $clock)->builderHammers ===
                $fixture->before->builderHammers,
            'an unflagged receipt replays without the starter-project hammer',
        );
        // The flag alone pays nothing: a finish that completes no project keeps the count.
        $early = integrityData($fixture->before);
        $early['town']['buildings']['well'] = 2;
        $earlyStart = $validator->accept(integrityObject($early), null, $clock);
        $earlyAfter = integrityData($fixture->after);
        $earlyAfter['town']['buildings']['well'] = 2;
        integrityDenied(
            fn() => $validator->accept(integrityObject($earlyAfter), $earlyStart, $clock),
            'save_integrity_mismatch',
            'an unfinished starter project cannot claim its hammer',
        );
    }
    if ($fixture->name === 'victory after 175 moves and an expired speed target') {
        $middle = integrityData($fixture->before);
        $firstAction = integrityData($fixture->after)['integrity']['actions'][0];
        $middle['issuedRun'] = $firstAction['data']['runId'];
        $middle['integrity']['actions'] = [$firstAction];
        $enrolled = $validator->accept(integrityObject($middle), null, $clock);
        assertIntegrity(
            $validator->accept($fixture->after, $enrolled, $clock)->settledRun ===
                $firstAction['data']['runId'],
            'enrolling mid-normal puzzle preserves completion and unlimited moves',
        );
    }
}

// A Shuffle whose resolution finishes the puzzle is spent before its victory, as every
// other power is. Saves queued by earlier builds spent it after the victory: both replay,
// and neither can spend a Shuffle the town does not have.
$shuffleWin = null;
foreach ($fixtures->fixtures as $fixture) {
    if ($fixture->name === 'victory after 175 moves and an expired speed target') {
        $shuffleWin = $fixture;
    }
}
if ($shuffleWin === null) {
    throw new RuntimeException('The frontend parity fixtures need a normal victory.');
}
foreach (['before', 'after'] as $order) {
    foreach ([1, 0] as $owned) {
        $before = integrityData($shuffleWin->before);
        foreach ($before['powers'] as &$power) {
            if ($power['id'] === 'shuffle') {
                $power['quantity'] = $owned;
            }
        }
        unset($power);
        $after = integrityData($shuffleWin->after);
        $actions = $after['integrity']['actions'];
        $victory = array_search('victory', array_column($actions, 'kind'), true);
        $spend = integrityAction(0, 'power-spend', [
            'itemId' => 'shuffle',
            'at' => $actions[$victory]['data']['at'],
        ]);
        array_splice($actions, $order === 'before' ? $victory : $victory + 1, 0, [$spend]);
        foreach ($actions as $index => &$action) {
            $action['sequence'] = $after['integrity']['baseSequence'] + $index + 1;
        }
        unset($action);
        $after['integrity']['actions'] = $actions;
        $clock = $shuffleWin->serverNow;
        $baseline = $validator->accept(
            integrityObject($before),
            null,
            $shuffleWin->baselineServerNow ?? $clock,
        );
        if (!$owned) {
            integrityDenied(
                fn() => $validator->accept(integrityObject($after), $baseline, $clock),
                'save_integrity_mismatch',
                'a winning shuffle spent ' . $order . ' its victory without one stored',
            );
            continue;
        }
        $played = integrityData($validator->accept(integrityObject($after), $baseline, $clock));
        $shuffles = array_column($played['powers'], 'quantity', 'id')['shuffle'];
        assertIntegrity(
            $shuffles === 0 && $played['settledRun'] === $after['settledRun'],
            'a winning shuffle spent ' . $order . ' its victory replays once',
        );
    }
}

// The space helmet pays an hour of saloon takings once per completed puzzle. A find while
// visiting another town needs the server's receipt for exactly this town and time.
$helmet = null;
foreach ($fixtures->fixtures as $fixture) {
    if ($fixture->name === 'space helmet found once for its completed puzzle') {
        $helmet = $fixture;
    }
}
if ($helmet === null) {
    throw new RuntimeException('The frontend parity fixtures need a space-helmet find.');
}
$clock = $helmet->serverNow;
$helmetTown = integrityUuid(900);
$helmetStart = $validator->accept($helmet->before, null, $clock, false, [], $helmetTown);
$helmetFound = integrityData($helmet->after);
$helmetAction = $helmetFound['integrity']['actions'][0];
$hourOfTakings = $helmetFound['town']['coins'] - $helmet->before->town->coins;
assertIntegrity(
    $hourOfTakings > 1 &&
        $validator->accept($helmet->after, $helmetStart, $clock, false, [], $helmetTown)->town
            ->helmetRun === 12,
    'the helmet wearer pays an hour of saloon takings for its completed puzzle',
);
$twice = $helmetFound;
$twice['integrity']['actions'][] = array_replace($helmetAction, [
    'sequence' => 2,
    'id' => integrityUuid(901),
]);
$twice['town']['coins'] += $hourOfTakings;
integrityDenied(
    fn() => $validator->accept(
        integrityObject($twice),
        $helmetStart,
        $clock,
        false,
        [],
        $helmetTown,
    ),
    'save_integrity_mismatch',
    'the helmet pays once per completed puzzle',
);
$ahead = $helmetFound;
$ahead['integrity']['actions'][0]['data']['run'] = 13;
$ahead['town']['helmetRun'] = 13;
integrityDenied(
    fn() => $validator->accept(
        integrityObject($ahead),
        $helmetStart,
        $clock,
        false,
        [],
        $helmetTown,
    ),
    'save_integrity_mismatch',
    'the helmet cannot be found for a puzzle not yet completed',
);
$debut = array_search('tomorrow', $rules['eraOrder'], true);
assertIntegrity(
    $debut > 0 &&
        $validator->spaceHelmetOut('tomorrow') &&
        $validator->spaceHelmetOut(end($rules['eraOrder'])) &&
        !$validator->spaceHelmetOut($rules['eraOrder'][$debut - 1]) &&
        !$validator->spaceHelmetOut('no-such-era') &&
        !$validator->spaceHelmetOut(null),
    'there is a helmet to find from its debut era on',
);
// A visitor's find pays half an hour of this town's own takings.
$halfHour = intdiv($hourOfTakings, 2);
$visited = function (array $finds) use ($helmet, $helmetAction, $halfHour): object {
    $profile = integrityData($helmet->before);
    $profile['integrity']['actions'] = [];
    foreach ($finds as $n => [$foundAt, $receipt]) {
        $profile['integrity']['actions'][] = [
            'sequence' => $n + 1,
            'id' => integrityUuid(910 + $n),
            'kind' => 'helmet-visitor',
            'data' => [
                'at' => $helmetAction['data']['at'],
                'foundAt' => $foundAt,
                'receipt' => $receipt,
            ],
        ];
        $profile['town']['coins'] += $halfHour;
        $profile['town']['helmetVisitAt'] = $foundAt;
    }
    return integrityObject($profile);
};
$foundAt = $clock - 3600000;
$receipt = SaveIntegrity::helmetReceipt($helmetTown, $foundAt);
$redeemed = $validator->accept(
    $visited([[$foundAt, $receipt]]),
    $helmetStart,
    $clock,
    false,
    [],
    $helmetTown,
);
assertIntegrity(
    $redeemed->town->helmetVisitAt === $foundAt &&
        $redeemed->town->coins === $helmet->before->town->coins + $halfHour,
    'a find while visiting redeems half an hour of this town\'s saloon takings',
);
$fullHour = integrityData($visited([[$foundAt, $receipt]]));
$fullHour['town']['coins'] += $hourOfTakings - $halfHour;
integrityDenied(
    fn() => $validator->accept(
        integrityObject($fullHour),
        $helmetStart,
        $clock,
        false,
        [],
        $helmetTown,
    ),
    'save_integrity_mismatch',
    'a visitor\'s find cannot pay the owner\'s full hour',
);
$later = $clock - 1000;
assertIntegrity(
    $validator->accept(
        $visited([
            [$foundAt, $receipt],
            [$later, SaveIntegrity::helmetReceipt($helmetTown, $later)],
        ]),
        $helmetStart,
        $clock,
        false,
        [],
        $helmetTown,
    )->town->helmetVisitAt === $later,
    'several finds since the last redemption each pay once, oldest first',
);
foreach (
    [
        'a forged receipt' => [[$foundAt, str_repeat('0', 64)]],
        'another town\'s receipt' => [
            [$foundAt, SaveIntegrity::helmetReceipt(integrityUuid(902), $foundAt)],
        ],
        'a receipt for another time' => [[$later, $receipt]],
        'the same find twice' => [[$foundAt, $receipt], [$foundAt, $receipt]],
    ]
    as $label => $finds
) {
    integrityDenied(
        fn() => $validator->accept($visited($finds), $helmetStart, $clock, false, [], $helmetTown),
        'save_integrity_mismatch',
        $label . ' pays no helmet reward',
    );
}
$again = integrityData($redeemed);
$again['integrity']['actions'] = [
    [
        'sequence' => $again['integrity']['baseSequence'] + 1,
        'id' => integrityUuid(920),
        'kind' => 'helmet-visitor',
        'data' => ['at' => $clock, 'foundAt' => $foundAt, 'receipt' => $receipt],
    ],
];
$again['town']['coins'] += $halfHour;
$next = $again;
$next['integrity']['actions'][0]['data']['foundAt'] = $later;
$next['integrity']['actions'][0]['data']['receipt'] = SaveIntegrity::helmetReceipt(
    $helmetTown,
    $later,
);
$next['town']['helmetVisitAt'] = $later;
assertIntegrity(
    $validator->accept(integrityObject($next), $redeemed, $clock, false, [], $helmetTown)->town
        ->helmetVisitAt === $later,
    'a later find redeems after an earlier one',
);
integrityDenied(
    fn() => $validator->accept(integrityObject($again), $redeemed, $clock, false, [], $helmetTown),
    'save_integrity_mismatch',
    'a redeemed find cannot be redeemed again later',
);

// The wandering pair replays through the same contract as the helmet, on its own fields:
// one find never uses up the other, and a receipt only redeems the find it was signed for.
// These rules bring its debut forward so the helmet's fixture town has both finds out.
$pairRules = $rules;
$pairRules['economy']['hiddenFinds']['wanderers']['debut'] = 'tomorrow';
$pairValidator = new SaveIntegrity($pairRules);
assertIntegrity(
    isset($rules['economy']['hiddenFinds']['wanderers']) &&
        $rules['economy']['hiddenFinds']['wanderers']['rewardHours'] ===
            $rules['economy']['hiddenFinds']['helmet']['rewardHours'] &&
        $validator->hiddenFindOut('wanderers', 'hollow-rising') &&
        !$validator->hiddenFindOut('wanderers', 'tomorrow') &&
        !$validator->hiddenFindOut('no-such-find', 'hollow-rising'),
    'the wandering pair pays what the helmet pays, from New Hollow Rising on',
);
$pairStart = $pairValidator->accept($helmet->before, null, $clock, false, [], $helmetTown);
$both = $helmetFound;
$both['integrity']['actions'][] = [
    'sequence' => 2,
    'id' => integrityUuid(930),
    'kind' => 'wanderers-find',
    'data' => $helmetAction['data'],
];
$both['town']['coins'] += $hourOfTakings;
$both['town']['wanderersRun'] = 12;
$bothFound = $pairValidator->accept(
    integrityObject($both),
    $pairStart,
    $clock,
    false,
    [],
    $helmetTown,
);
assertIntegrity(
    $bothFound->town->helmetRun === 12 &&
        $bothFound->town->wanderersRun === 12 &&
        $bothFound->town->coins === $helmet->before->town->coins + 2 * $hourOfTakings,
    'the helmet and the pair are each found once for the same completed puzzle',
);
$pairTwice = $both;
$pairTwice['integrity']['actions'][] = array_replace($both['integrity']['actions'][1], [
    'sequence' => 3,
    'id' => integrityUuid(931),
]);
$pairTwice['town']['coins'] += $hourOfTakings;
integrityDenied(
    fn() => $pairValidator->accept(
        integrityObject($pairTwice),
        $pairStart,
        $clock,
        false,
        [],
        $helmetTown,
    ),
    'save_integrity_mismatch',
    'the pair pays once per completed puzzle',
);
integrityDenied(
    fn() => $validator->accept(
        integrityObject($both),
        $helmetStart,
        $clock,
        false,
        [],
        $helmetTown,
    ),
    'save_integrity_mismatch',
    'the pair cannot be found before its debut era',
);
$pairVisit = function (string $receipt) use ($helmet, $helmetAction, $halfHour, $foundAt): object {
    $profile = integrityData($helmet->before);
    $profile['integrity']['actions'] = [
        [
            'sequence' => 1,
            'id' => integrityUuid(932),
            'kind' => 'wanderers-visitor',
            'data' => [
                'at' => $helmetAction['data']['at'],
                'foundAt' => $foundAt,
                'receipt' => $receipt,
            ],
        ],
    ];
    $profile['town']['coins'] += $halfHour;
    $profile['town']['wanderersVisitAt'] = $foundAt;
    return integrityObject($profile);
};
$pairRedeemed = $validator->accept(
    $pairVisit(SaveIntegrity::hiddenFindReceipt('wanderers', $helmetTown, $foundAt)),
    $helmetStart,
    $clock,
    false,
    [],
    $helmetTown,
);
assertIntegrity(
    $pairRedeemed->town->wanderersVisitAt === $foundAt && $pairRedeemed->town->helmetVisitAt === 0,
    'a visiting find of the pair redeems on its own field, in any era of the finder\'s town',
);
integrityDenied(
    fn() => $validator->accept($pairVisit($receipt), $helmetStart, $clock, false, [], $helmetTown),
    'save_integrity_mismatch',
    'a helmet receipt redeems no wandering pair',
);
// A save from before the pair has none of its fields: it is accepted and they start at 0.
$legacy = integrityData($helmet->before);
unset($legacy['town']['wanderersRun'], $legacy['town']['wanderersVisitAt']);
$legacyStart = $validator->accept(integrityObject($legacy), null, $clock, false, [], $helmetTown);
assertIntegrity(
    $legacyStart->town->helmetRun === 11 &&
        $validator->accept($helmet->after, $legacyStart, $clock, false, [], $helmetTown)->town
            ->helmetRun === 12,
    'a save from before the pair keeps its helmet state and replays its helmet find',
);

// A signed older checkpoint authenticates the economic branch, while an archived
// complete target tuple identifies the actual old board's reward thresholds.
// Changing the latest board must not invalidate a legitimate offline completion.
$oldBoard = $fixtures->fixtures[0];
$played = integrityData($oldBoard->after);
$victoryIndex = null;
foreach ($played['integrity']['actions'] as $index => $action) {
    if ($action['kind'] === 'victory') {
        $victoryIndex = $index;
        break;
    }
}
if ($victoryIndex === null) {
    throw new RuntimeException('The frontend parity fixture needs an actual victory receipt.');
}
$claim = $played['integrity']['actions'][$victoryIndex]['data'];
$level = $claim['levelId'];
$oldTargets = [
    'chestTarget' => $claim['target'],
    'starScoreTarget' => $claim['starTarget'],
    'speedTargetMs' => $claim['speedTargetMs'],
];
$oldRules = $rules;
$oldRules['levels'][$level] = array_replace($oldRules['levels'][$level], $oldTargets);
unset($oldRules['levels'][$level]['compatibleTargets']);
$oldValidator = new SaveIntegrity($oldRules);
$scope = 'threshold-migration-town';
$oldCheckpoint = $oldValidator->accept(
    $oldBoard->before,
    null,
    $oldBoard->serverNow,
    false,
    [],
    $scope,
);
$played['integrity']['checkpoint'] = $oldCheckpoint->integrity->checkpoint;
$changedRules = $oldRules;
$changedRules['levels'][$level]['chestTarget'] = $claim['score'] + 1;
$changedRules['levels'][$level]['starScoreTarget'] = $claim['score'] + 1;
$changedRules['levels'][$level]['speedTargetMs'] = $claim['elapsedMs'] + 1;
$changedValidator = new SaveIntegrity($changedRules);
$newCheckpoint = $changedValidator->accept(
    $oldCheckpoint,
    $oldCheckpoint,
    $oldBoard->serverNow,
    false,
    [],
    $scope,
);
integrityDenied(
    fn() => $changedValidator->accept(
        integrityObject($played),
        $newCheckpoint,
        $oldBoard->serverNow,
        true,
        [],
        $scope,
    ),
    'save_integrity_mismatch',
    'unregistered changed targets would hold an otherwise legitimate old board',
);
$changedRules['levels'][$level]['compatibleTargets'] = [$oldTargets];
$compatibleValidator = new SaveIntegrity($changedRules);
$completed = $compatibleValidator->accept(
    integrityObject($played),
    $newCheckpoint,
    $oldBoard->serverNow,
    true,
    [],
    $scope,
);
assertIntegrity(
    $completed->records->$level->stars === $oldBoard->after->records->$level->stars &&
        $completed->town->coins === $oldBoard->after->town->coins,
    'signed old offline completion keeps its earned stars and rewards across raised board thresholds',
);
assertIntegrity(
    SaveIntegrity::receipt($completed)['ackSequence'] ===
        $played['integrity']['baseSequence'] + count($played['integrity']['actions']),
    'compatible historical board receipts advance their existing journal normally',
);
$invented = $played;
foreach (['target', 'starTarget', 'speedTargetMs'] as $field) {
    $invented['integrity']['actions'][$victoryIndex]['data'][$field] = 1;
}
integrityDenied(
    fn() => $compatibleValidator->accept(
        integrityObject($invented),
        $newCheckpoint,
        $oldBoard->serverNow,
        true,
        [],
        $scope,
    ),
    'save_integrity_mismatch',
    'invented lower targets cannot become reward rules',
);
$mixed = $played;
$mixed['integrity']['actions'][$victoryIndex]['data']['speedTargetMs'] = 1;
integrityDenied(
    fn() => $compatibleValidator->accept(
        integrityObject($mixed),
        $newCheckpoint,
        $oldBoard->serverNow,
        true,
        [],
        $scope,
    ),
    'save_integrity_mismatch',
    'matching two archived target values cannot authorize a mixed threshold tuple',
);
$current = $played;
foreach (['target', 'starTarget', 'speedTargetMs'] as $field) {
    unset($current['integrity']['actions'][$victoryIndex]['data'][$field]);
}
assertIntegrity(
    $oldValidator->accept(
        integrityObject($current),
        $oldCheckpoint,
        $oldBoard->serverNow,
        false,
        [],
        $scope,
    )->town->coins === $oldBoard->after->town->coins,
    'older receipts without declared targets retain the current-rule fallback',
);
$invalidHistory = $changedRules;
$invalidHistory['levels'][$level]['compatibleTargets'] = [
    ['chestTarget' => 1, 'starScoreTarget' => 1, 'speedTargetMs' => []],
];
integrityDenied(
    fn() => (new SaveIntegrity($invalidHistory))->accept(
        $oldBoard->before,
        null,
        $oldBoard->serverNow,
    ),
    'save_rules_unsupported',
    'incomplete authoritative target history safely holds sync',
);

// Use a captured real frontend completion, changing only its claimed mining
// quantity. This tests the boundary after full semantic/economic replay.
function integrityMining(object $fixture, int $jewels): object
{
    $after = integrityData($fixture->after);
    foreach ($after['integrity']['actions'] as &$action) {
        if ($action['kind'] === 'victory') {
            $after['town']['coins'] += $jewels - $action['data']['jewels'];
            $action['data']['jewels'] = $jewels;
        }
    }
    return integrityObject($after);
}
function integrityPreGuard(object $checkpoint): object
{
    $profile = integrityData($checkpoint);
    unset(
        $profile['integrity']['context']['moneyBudget'],
        $profile['integrity']['context']['moneyGross'],
    );
    [$body] = explode('.', $profile['integrity']['checkpoint']);
    $payload = json_decode(
        gzuncompress(base64_decode(strtr($body, '-_', '+/'))),
        true,
        64,
        JSON_THROW_ON_ERROR,
    );
    unset($payload['context']['moneyBudget'], $payload['context']['moneyGross']);
    $body = rtrim(
        strtr(base64_encode(gzcompress(json_encode($payload, JSON_THROW_ON_ERROR), 6)), '+/', '-_'),
        '=',
    );
    $profile['integrity']['checkpoint'] =
        $body .
        '.' .
        hash_hmac('sha256', 'prospect-hollow:save-checkpoint:v1:' . $body, $_ENV['APP_SECRET']);
    return integrityObject($profile);
}
$moneyScope = 'money-budget-town';
$moneyFixture = $fixtures->fixtures[0];
$moneyClock = $moneyFixture->serverNow;
$moneyAnchor = $validator->accept($moneyFixture->before, null, $moneyClock, false, [], $moneyScope);
// Version 3 caps the level's chest value with the town era it was issued in.
$chestCoins = fn(int $level, int $version, string $era) => $version >= 3
    ? min($rules['levels'][$level]['chestCoins'][3], $rules['eras'][$era]['chestCoinCap'])
    : $rules['levels'][$level]['chestCoins'][$version];
$coinBase = $chestCoins(
    1,
    $rules['rewards']['chestEconomyVersion'],
    $moneyFixture->before->town->era,
);
$reserved = (int) floor($coinBase * 1.5 + 0.5);
$exact = integrityMining($moneyFixture, 10000 - $reserved);
$tooMuch = integrityMining($moneyFixture, 10001 - $reserved);
$_ENV['SAVE_MONEY_GUARD_MODE'] = 'hold';
$exactResult = $validator->accept($exact, $moneyAnchor, $moneyClock, false, [], $moneyScope);
assertIntegrity(
    SaveIntegrity::receipt($exactResult)['moneyBudget']['newGrossCharge'] == 10000,
    'full replay accepts exact mining plus chest-entitlement boundary',
);
integrityDenied(
    fn() => $validator->accept($tooMuch, $moneyAnchor, $moneyClock, false, [], $moneyScope),
    'save_money_review',
    'boundary plus one has optional cloud review',
);
assertIntegrity(
    $moneyAnchor->town->coins === $moneyFixture->before->town->coins &&
        count($tooMuch->integrity->actions) > 0,
    'held cloud update preserves both accepted snapshot and outgoing local journal',
);
$_ENV['SAVE_MONEY_GUARD_MODE'] = 'observe';
$observed = $validator->accept($tooMuch, $moneyAnchor, $moneyClock, false, [], $moneyScope);
assertIntegrity(
    $observed->town->coins === $tooMuch->town->coins &&
        SaveIntegrity::receipt($observed)['moneyBudget']['status'] === 'review',
    'default observation saves full progress with review metadata',
);
$rapid = $validator->accept($observed, $observed, $moneyClock, false, [], $moneyScope);
assertIntegrity(
    SaveIntegrity::receipt($rapid)['moneyBudget']['debt'] == 1 &&
        SaveIntegrity::receipt($rapid)['moneyBudget']['newGrossCharge'] == 0,
    'rapid saves cannot renew the initial allowance or erase audit debt',
);
$paidReview = $validator->accept($rapid, $rapid, $moneyClock + 1000, false, [], $moneyScope);
assertIntegrity(
    $paidReview->integrity->context->moneyBudget->debt == 0 &&
        $paidReview->integrity->context->moneyBudget->reviewCount === 1 &&
        $paidReview->integrity->context->moneyBudget->lastReview->status === 'review',
    'harmless sync after elapsed debt repayment retains durable money review',
);
$reviewRestore = $validator->accept(
    $moneyAnchor,
    $paidReview,
    $moneyClock + 1000,
    true,
    [],
    $moneyScope,
);
assertIntegrity(
    $reviewRestore->integrity->context->moneyBudget->reviewCount === 1 &&
        $reviewRestore->integrity->context->moneyBudget->lastReview->serverAt === $moneyClock,
    'signed old backup cannot erase durable latest-town review record',
);
$spoof = integrityData($tooMuch);
$spoof['integrity']['clientAt'] = $moneyClock + 365 * 86400000;
$spoof['integrity']['context'] = [
    'moneyGross' => 0,
    'moneyBudget' => ['credit' => 900000000, 'serverAt' => 0],
];
$spoofed = $validator->accept(
    integrityObject($spoof),
    $moneyAnchor,
    $moneyClock,
    false,
    [],
    $moneyScope,
);
assertIntegrity(
    SaveIntegrity::receipt($spoofed)['moneyBudget']['debt'] == 1,
    'client clock and invented context cannot replenish budget',
);
$zeroMining = $validator->accept(
    integrityMining($moneyFixture, 0),
    $moneyAnchor,
    $moneyClock,
    false,
    [],
    $moneyScope,
);
assertIntegrity(
    SaveIntegrity::receipt($zeroMining)['moneyBudget']['newGrossCharge'] === $reserved,
    'zero-jewel completion still accounts for its new chest entitlement',
);

// A purchase in the same batch must not hide newly minted wallet money.
$shopBefore = integrityData($moneyFixture->before);
$shopBefore['town']['buildings']['shop'] = 1;
$shopAfter = integrityData(integrityMining($moneyFixture, 10020));
$shopAfter['town']['buildings']['shop'] = 1;
$shopAfter['shopStock'] = [['id' => 'clear-row', 'sold' => true]];
$shopAfter['shopVisit'] = 1;
foreach ($shopAfter['integrity']['actions'] as &$action) {
    if ($action['kind'] === 'victory') {
        $action['data']['shopStock'] = [['id' => 'clear-row', 'sold' => false]];
        $action['data']['shopVisit'] = 1;
    }
}
unset($action);
$shopItem = $rules['shop']['items'][0];
$shopAfter['town']['coins'] -= $shopItem['price'];
foreach ($shopAfter['powers'] as &$power) {
    if ($power['id'] === $shopItem['id']) {
        $power['quantity'] += $shopItem['quantity'];
    }
}
unset($power);
$shopAfter['integrity']['actions'][] = integrityAction(4, 'shop-buy', [
    'itemId' => $shopItem['id'],
    'visit' => 1,
]);
$shopAnchor = $validator->accept(integrityObject($shopBefore), null, $moneyClock);
$spent = $validator->accept(integrityObject($shopAfter), $shopAnchor, $moneyClock);
assertIntegrity(
    $spent->town->coins < 10000 &&
        SaveIntegrity::receipt($spent)['moneyBudget']['newGrossCharge'] == 10020 + $reserved,
    'spending cannot conceal gross money creation below final wallet allowance',
);

// Accepted rewards and reserves transfer value already accounted for.
foreach ($fixtures->fixtures as $fixture) {
    if (
        in_array(
            $fixture->name,
            [
                'saloon collection preserves four offline hours',
                'raid bell refund and ordinary raid acknowledgment',
                'protected raid bounty and rescheduling retain the seen receipt',
            ],
            true,
        )
    ) {
        $start = $validator->accept($fixture->before, null, $fixture->serverNow);
        $finish = $validator->accept($fixture->after, $start, $fixture->serverNow);
        assertIntegrity(
            SaveIntegrity::receipt($finish)['moneyBudget']['newGrossCharge'] == 0,
            $fixture->name . ' remains exempt from new-money accounting',
        );
    }
}
$pendingData = integrityData($fixtures->fixtures[3]->after);
$claimAction = array_pop($pendingData['integrity']['actions']);
if ($claimAction['kind'] !== 'chest-claim') {
    throw new RuntimeException('Pending-reward fixture must end with its reload claim.');
}
$victoryAction = $pendingData['integrity']['actions'][1];
$pendingReward = $chestCoins(
    $victoryAction['data']['levelId'],
    $rules['rewards']['chestEconomyVersion'],
    $pendingData['town']['era'],
);
$pendingData['town']['coins'] -= $pendingReward;
$pendingData['pendingChests'] = [
    [
        'id' => $claimAction['data']['chestId'],
        'runId' => $claimAction['data']['runId'],
        'source' => $claimAction['data']['source'],
        'levelId' => $claimAction['data']['levelId'],
        'economyVersion' => $rules['rewards']['chestEconomyVersion'],
        'era' => $pendingData['town']['era'],
        'items' => [['id' => 'coins', 'kind' => 'coins', 'quantity' => $pendingReward]],
    ],
];
$pendingStart = $validator->accept($fixtures->fixtures[3]->before, null, $moneyClock);
$pendingAccepted = $validator->accept(integrityObject($pendingData), $pendingStart, $moneyClock);
assertIntegrity(
    SaveIntegrity::receipt($pendingAccepted)['moneyBudget']['newReservedCoins'] == $reserved,
    'pending full-bag reward reserves the largest legal purse at creation',
);
foreach ([1, 2, 3] as $economyVersion) {
    $cached = integrityData($pendingAccepted);
    $cached['pendingChests'][0]['economyVersion'] = $economyVersion;
    // This is an existing accepted entitlement, including legacy economy version1.
    $cached['integrity']['actions'] = [];
    $cached['integrity']['baseSequence'] = 0;
    $cached['integrity']['epoch'] = integrityUuid(500 + $economyVersion);
    $cacheAnchor = $validator->accept(integrityObject($cached), null, $moneyClock);
    $claimed = integrityData($cacheAnchor);
    $claimed['pendingChests'] = [];
    $cash = (int) floor($chestCoins(1, $economyVersion, $cached['town']['era']) * 1.5 + 0.5);
    $claimed['town']['coins'] += $cash;
    $claimed['integrity']['actions'] = [
        integrityAction(1, 'chest-claim', [
            'chestId' => $claimAction['data']['chestId'],
            'selection' => 'coins-big',
        ]),
    ];
    $claimResult = $validator->accept(
        integrityObject($claimed),
        $cacheAnchor,
        $moneyClock + 3600000,
    );
    assertIntegrity(
        $claimResult->town->coins === $claimed['town']['coins'] &&
            SaveIntegrity::receipt($claimResult)['moneyBudget']['newGrossCharge'] == 0,
        'delayed maximum purse claim uses accepted economy version' .
            $economyVersion .
            ' entitlement without a second charge',
    );
}
// A chest is claimed once. A second receipt for it, paid or not, is a mismatch: the
// client must never record one (testing/campaign.test.js keeps receipt refreshes away
// from a chest that is still being opened).
foreach ([0, 1] as $paidTwice) {
    $twice = $claimed;
    $twice['town']['coins'] += $paidTwice * $cash;
    $twice['integrity']['actions'][] = integrityAction(2, 'chest-claim', [
        'chestId' => $claimAction['data']['chestId'],
        'selection' => 'coins-big',
    ]);
    $label = $paidTwice ? 'a chest claimed and paid twice' : 'a second receipt for a claimed chest';
    try {
        $validator->accept(integrityObject($twice), $cacheAnchor, $moneyClock + 3600000);
        throw new RuntimeException($label . ' was accepted');
    } catch (ApiError $error) {
        assertIntegrity(
            $error->status === 422 &&
                ($error->details['code'] ?? null) === 'save_integrity_mismatch' &&
                ($error->details['field'] ?? null) === 'chest-claim',
            $label . ' is rejected at its second claim',
        );
    }
}

$_ENV['SAVE_MONEY_GUARD_MODE'] = 'hold';
$active = integrityData($moneyFixture->before);
$active['issuedRun'] = 1;
$active['integrity']['actions'] = [$moneyFixture->after->integrity->actions[0]];
$activeAnchor = $validator->accept(
    integrityObject($active),
    $moneyAnchor,
    $moneyClock,
    false,
    [],
    $moneyScope,
);
for ($i = 1; $i <= 4; $i++) {
    $activeAnchor = $validator->accept(
        $activeAnchor,
        $activeAnchor,
        $moneyClock + $i * 900000,
        false,
        [],
        $moneyScope,
    );
}
$longCompletion = $validator->accept(
    integrityMining($moneyFixture, 1000000),
    $activeAnchor,
    $moneyClock + 3600000,
    false,
    [],
    $moneyScope,
);
assertIntegrity(
    SaveIntegrity::receipt($longCompletion)['moneyBudget']['carriedCredit'] == 3610000,
    'long active puzzle retains elapsed allowance despite intermediate syncs',
);
$longOffline = $validator->accept(
    integrityMining($moneyFixture, 100000000),
    $moneyAnchor,
    $moneyClock + 72 * 3600000,
    false,
    [],
    $moneyScope,
);
assertIntegrity(
    SaveIntegrity::receipt($longOffline)['moneyBudget']['status'] === 'within_estimate',
    'long offline progress has no elapsed-credit bucket cap',
);
$signedExact = integrityData($exact);
$signedExact['integrity']['checkpoint'] = $moneyAnchor->integrity->checkpoint;
$restoredMoney = $validator->accept($moneyAnchor, $exactResult, $moneyClock, true, [], $moneyScope);
assertIntegrity(
    $restoredMoney->integrity->context->moneyBudget->credit == 0 &&
        $restoredMoney->integrity->context->moneyBudget->highWater == 10000,
    'signed old restore retains latest money ledger rather than resetting burst',
);
$replayedMoney = $validator->accept(
    integrityObject($signedExact),
    $restoredMoney,
    $moneyClock,
    true,
    [],
    $moneyScope,
);
assertIntegrity(
    SaveIntegrity::receipt($replayedMoney)['moneyBudget']['newGrossCharge'] == 0,
    'signed branch replay avoids charging previously accepted gains again',
);
$signedTooMuch = integrityData($tooMuch);
$signedTooMuch['integrity']['checkpoint'] = $moneyAnchor->integrity->checkpoint;
integrityDenied(
    fn() => $validator->accept(
        integrityObject($signedTooMuch),
        $replayedMoney,
        $moneyClock,
        true,
        [],
        $moneyScope,
    ),
    'save_money_review',
    'restore cannot renew credit for new gain beyond accepted high-water',
);
$preGuard = integrityPreGuard($moneyAnchor);
$migratedBudget = $validator->accept(
    integrityMining($moneyFixture, 19250),
    $preGuard,
    $moneyClock,
    false,
    [],
    $moneyScope,
    $moneyClock - 10000,
);
assertIntegrity(
    SaveIntegrity::receipt($migratedBudget)['moneyBudget']['estimatedAllowance'] == 20000,
    'old tracked checkpoint upgrade uses trusted cloud timestamp for offline allowance',
);
$oldBackup = integrityData($exact);
$oldBackup['integrity']['checkpoint'] = $preGuard->integrity->checkpoint;
integrityDenied(
    fn() => $validator->accept(
        integrityObject($oldBackup),
        $exactResult,
        $moneyClock,
        true,
        [],
        $moneyScope,
    ),
    'save_money_review',
    'pre-guard signed recovery conservatively retains latest credit without a new burst',
);
$oldRecovered = $validator->accept(
    integrityObject($oldBackup),
    $exactResult,
    $moneyClock + 10000,
    true,
    [],
    $moneyScope,
);
assertIntegrity(
    SaveIntegrity::receipt($oldRecovered)['moneyBudget']['newGrossCharge'] == 10000,
    'pre-guard signed recovery can use genuine subsequent server elapsed time',
);

// Deep payouts use the authoritative level multiplier, not client-supplied depth.
$deepLevel = $rules['levelCount'];
$deepDef = $rules['levels'][$deepLevel];
$deepBefore = integrityData($moneyFixture->before);
for ($id = 1; $id < $deepLevel; $id++) {
    $deepBefore['records'][$id] = ['score' => 0, 'stars' => 1];
}
$deepAfter = integrityData($moneyFixture->after);
$deepAfter['records'] = $deepBefore['records'];
$deepScore = max($deepDef['chestTarget'], $deepDef['starScoreTarget'] * 3);
$deepElapsed = $moneyFixture->after->integrity->actions[1]->data->elapsedMs;
$deepAfter['records'][$deepLevel] = [
    'score' => $deepScore,
    'stars' => 3,
    'bestTimeMs' => $deepElapsed,
];
$deepAfter['town']['coins'] = 9900 * $deepDef['miningMultiplier'];
foreach ($deepAfter['integrity']['actions'] as &$action) {
    if (isset($action['data']['levelId'])) {
        $action['data']['levelId'] = $deepLevel;
    }
}
unset($action);
$deepVictory = &$deepAfter['integrity']['actions'][1]['data'];
$deepVictory['jewels'] = 9900;
$deepVictory['score'] = $deepScore;
$deepVictory['target'] = $deepDef['chestTarget'];
$deepVictory['starTarget'] = $deepDef['starScoreTarget'];
$deepVictory['speedTargetMs'] = $deepDef['speedTargetMs'];
unset($deepVictory);
$gift = $rules['chapters'][$deepDef['chapterIndex']]['gift'];
foreach ($deepAfter['powers'] as &$power) {
    if ($power['id'] === $gift['id']) {
        $power['quantity'] += $gift['quantity'];
    }
}
unset($power);
$deepAnchor = $validator->accept(integrityObject($deepBefore), null, $moneyClock);
$deepResult = $validator->accept(integrityObject($deepAfter), $deepAnchor, $moneyClock);
assertIntegrity(
    $deepResult->town->coins > 10000 &&
        SaveIntegrity::receipt($deepResult)['moneyBudget']['maxMultiplier'] ===
            $deepDef['miningMultiplier'] &&
        SaveIntegrity::receipt($deepResult)['moneyBudget']['status'] === 'within_estimate',
    'high-depth legitimate wallet gain is normalized by authoritative mining multiplier',
);
$_ENV['SAVE_MONEY_GUARD_MODE'] = 'observe';
$overflowBefore = $deepBefore;
foreach ($overflowBefore['powers'] as &$power) {
    if ($power['id'] === $gift['id']) {
        $power['quantity'] = 3;
    }
}
unset($power);
$overflowAfter = $deepAfter;
$overflowAfter['powers'] = $overflowBefore['powers'];
$overflowAfter['town']['coins'] +=
    $rules['chapters'][$deepDef['chapterIndex']]['overflowCoins'] +
    $chestCoins(
        $deepDef['id'],
        $rules['rewards']['chestEconomyVersion'],
        $overflowAfter['town']['era'],
    );
array_pop($overflowAfter['integrity']['actions']);
$overflowAfter['integrity']['actions'][1]['data']['chooseRewards'] = false;
$overflowAfter['integrity']['actions'][1]['data']['chests'][0]['rewardId'] = 'coins';
$overflowAnchor = $validator->accept(integrityObject($overflowBefore), null, $moneyClock);
$overflowResult = $validator->accept(integrityObject($overflowAfter), $overflowAnchor, $moneyClock);
$overflowCheck = SaveIntegrity::receipt($overflowResult)['moneyBudget'];
assertIntegrity(
    $overflowCheck['newMintedCoins'] === $overflowAfter['town']['coins'] &&
        $overflowCheck['newReservedCoins'] == 0 &&
        abs(
            $overflowCheck['newGrossCharge'] -
                $overflowAfter['town']['coins'] / $deepDef['miningMultiplier'],
        ) < 0.000001,
    'chapter gift overflow and immediate coin chest are included in new victory money',
);

// Version 3 chests follow the town era, while queued older receipts keep version 2.
$latestEra = $lastEra;
$eraChest = $chestCoins($deepLevel, 3, $latestEra);
$frontierChest = $chestCoins($deepLevel, 3, $overflowBefore['town']['era']);
assertIntegrity(
    $eraChest > $deepDef['chestCoins'][2] && $frontierChest === $deepDef['chestCoins'][2],
    'the latest era raises the deep chest above the version 2 cap',
);
$eraBefore = $overflowBefore;
$eraBefore['town']['era'] = $latestEra;
$eraAfter = $overflowAfter;
$eraAfter['town']['era'] = $latestEra;
$eraAfter['town']['coins'] += $eraChest - $frontierChest;
$eraAnchor = $validator->accept(integrityObject($eraBefore), null, $moneyClock);
assertIntegrity(
    $validator->accept(integrityObject($eraAfter), $eraAnchor, $moneyClock)->town->coins ===
        $eraAfter['town']['coins'],
    'an immediate coin chest pays the town era cap',
);
$legacyAfter = $eraAfter;
unset($legacyAfter['integrity']['actions'][1]['data']['economyVersion']);
$legacyAfter['town']['coins'] -= $eraChest - $deepDef['chestCoins'][2];
assertIntegrity(
    $validator->accept(integrityObject($legacyAfter), $eraAnchor, $moneyClock)->town->coins ===
        $legacyAfter['town']['coins'],
    'a queued receipt without a version keeps the version 2 chest',
);
$futureAfter = $eraAfter;
$futureAfter['integrity']['actions'][1]['data']['economyVersion'] =
    $rules['rewards']['chestEconomyVersion'] + 1;
integrityDenied(
    fn() => $validator->accept(integrityObject($futureAfter), $eraAnchor, $moneyClock),
    'save_integrity_mismatch',
    'an unpublished chest economy version',
);
$inflatedAfter = $overflowAfter;
$inflatedAfter['town']['coins'] += $eraChest - $frontierChest;
integrityDenied(
    fn() => $validator->accept(integrityObject($inflatedAfter), $overflowAnchor, $moneyClock),
    'save_integrity_mismatch',
    'a Frontier town claiming the latest era chest',
);
$unknownEra = integrityData($pendingAccepted);
$unknownEra['pendingChests'][0]['era'] = 'atlantis';
integrityDenied(
    fn() => $validator->accept(integrityObject($unknownEra), $pendingAccepted, $moneyClock),
    'save_integrity_invalid',
    'a version 3 pending chest from an unknown era',
);

$immediate = integrityData($moneyFixture->after);
array_pop($immediate['integrity']['actions']);
$immediate['integrity']['actions'][1]['data']['chooseRewards'] = false;
$immediateResult = $validator->accept(
    integrityObject($immediate),
    $moneyAnchor,
    $moneyClock,
    false,
    [],
    $moneyScope,
);
assertIntegrity(
    SaveIntegrity::receipt($immediateResult)['moneyBudget']['newGrossCharge'] == 1200 &&
        SaveIntegrity::receipt($immediateResult)['moneyBudget']['newReservedCoins'] == 0,
    'immediate non-cash chest does not reserve a later cash choice',
);
foreach ($fixtures->fixtures as $fixture) {
    if ($fixture->name === 'visitor reserve collection and a VIP purchase') {
        $vipStart = $validator->accept($fixture->before, null, $fixture->serverNow);
        $vipResult = $validator->accept($fixture->after, $vipStart, $fixture->serverNow);
        assertIntegrity(
            SaveIntegrity::receipt($vipResult)['moneyBudget']['newGrossCharge'] ===
                $rules['economy']['vipSpend']['bases'][2],
            'VIP new money is counted while saloon reserve transfer is exempt',
        );
    }
}

foreach ($fixtures->fixtures as $fixture) {
    if ($fixture->name !== 'VIP purchase at chapter 91') {
        continue;
    }
    $vipStart = $validator->accept($fixture->before, null, $fixture->serverNow);
    $vipResult = $validator->accept($fixture->after, $vipStart, $fixture->serverNow);
    assertIntegrity(
        $vipResult->town->coins === $vipStart->town->coins + 910,
        'v2 deep VIP pays 910',
    );
    $budget = SaveIntegrity::receipt($vipResult)['moneyBudget'];
    assertIntegrity(
        $budget['newGrossCharge'] === 910 && $budget['newMintedCoins'] === 910,
        'MoneyBudget charges the full scaled VIP payout, without mining normalization',
    );
    assertIntegrity(
        $validator->accept($vipResult, $vipResult, $fixture->serverNow)->town->coins ===
            $vipResult->town->coins,
        'accepted versioned VIP replay never pays twice',
    );
    $forged = integrityData($fixture->after);
    $forged['town']['coins']++;
    $forged['integrity']['actions'][0]['data']['amount'] = 911;
    integrityDenied(
        fn() => $validator->accept(integrityObject($forged), $vipStart, $fixture->serverNow),
        'save_integrity_mismatch',
        'forged VIP amount',
    );
    foreach ([3, -1, '1', '2', null, 2.5] as $version) {
        $unknown = integrityData($fixture->after);
        $unknown['integrity']['actions'][0]['data']['economyVersion'] = $version;
        integrityDenied(
            fn() => $validator->accept(integrityObject($unknown), $vipStart, $fixture->serverNow),
            'save_integrity_mismatch',
            'unknown VIP receipt version',
        );
    }
    foreach ([0 => 5, 1 => 455, 2 => 910] as $version => $amount) {
        $versioned = integrityData($fixture->after);
        $versioned['integrity']['actions'][0]['data']['economyVersion'] = $version;
        $versioned['town']['coins'] = $vipStart->town->coins + $amount;
        // Client amounts are never authoritative, even for a valid receipt.
        $versioned['integrity']['actions'][0]['data']['amount'] = 999999;
        $result = $validator->accept(integrityObject($versioned), $vipStart, $fixture->serverNow);
        assertIntegrity(
            $result->town->coins === $vipStart->town->coins + $amount,
            "VIP version $version derives its own amount at chapter 91",
        );
        $budget = SaveIntegrity::receipt($result)['moneyBudget'];
        assertIntegrity(
            $budget['newGrossCharge'] === $amount && $budget['newMintedCoins'] === $amount,
            "VIP version $version MoneyBudget charges the full amount",
        );
        assertIntegrity(
            $validator->accept($result, $result, $fixture->serverNow)->town->coins ===
                $result->town->coins,
            "accepted VIP version $version replay never pays twice",
        );
        $versioned['town']['coins']++;
        integrityDenied(
            fn() => $validator->accept(integrityObject($versioned), $vipStart, $fixture->serverNow),
            'save_integrity_mismatch',
            "forged VIP version $version wallet",
        );
    }
    $legacy = integrityData($fixture->after);
    unset($legacy['integrity']['actions'][0]['data']['economyVersion']);
    $legacy['town']['coins'] = $vipStart->town->coins + 5;
    $legacyResult = $validator->accept(integrityObject($legacy), $vipStart, $fixture->serverNow);
    assertIntegrity(
        $legacyResult->town->coins === $vipStart->town->coins + 5,
        'unversioned pending VIP receipt still pays exactly five at chapter 91',
    );
    $budget = SaveIntegrity::receipt($legacyResult)['moneyBudget'];
    assertIntegrity(
        $budget['newGrossCharge'] === 5 && $budget['newMintedCoins'] === 5,
        'legacy VIP MoneyBudget retains five coins',
    );
    assertIntegrity(
        $validator->accept($legacyResult, $legacyResult, $fixture->serverNow)->town->coins ===
            $legacyResult->town->coins,
        'accepted legacy VIP replay never pays twice',
    );
    foreach ([455, 910] as $amount) {
        $legacy['town']['coins'] = $vipStart->town->coins + $amount;
        integrityDenied(
            fn() => $validator->accept(integrityObject($legacy), $vipStart, $fixture->serverNow),
            'save_integrity_mismatch',
            'unversioned VIP receipt cannot claim a scaled reward',
        );
    }
}

// New Hollow's shops take VIP purchases on the valley's terms; its other buildings do not.
foreach ($fixtures->fixtures as $fixture) {
    if ($fixture->name !== 'VIP purchase at a New Hollow shop') {
        continue;
    }
    $vipStart = $validator->accept($fixture->before, null, $fixture->serverNow);
    $vipResult = $validator->accept($fixture->after, $vipStart, $fixture->serverNow);
    assertIntegrity(
        $vipResult->town->coins ===
            $vipStart->town->coins + $rules['economy']['vipSpend']['bases'][2],
        'a Moon shop VIP purchase pays the valley amount',
    );
    foreach (['settlerDomes', 'saucerPad'] as $building) {
        $elsewhere = integrityData($fixture->after);
        $elsewhere['integrity']['actions'][0]['data']['buildingId'] = $building;
        integrityDenied(
            fn() => $validator->accept(integrityObject($elsewhere), $vipStart, $fixture->serverNow),
            'save_integrity_mismatch',
            "VIP purchase at the Moon's $building",
        );
    }
}

// A newly generated protected encounter earns a bounty at creation, before the
// later acknowledgment transfers it to the wallet.
foreach ($fixtures->fixtures as $fixture) {
    if ($fixture->name === 'protected raid bounty and rescheduling retain the seen receipt') {
        $freshRaid = integrityData($fixture->before);
    }
}
$freshRaid['town']['events'] = [];
$freshRaid['town']['nextRaidRun'] = $freshRaid['town']['completedRuns'];
$raidAfter = $freshRaid;
$development = array_sum($freshRaid['town']['buildings']);
$riders =
    $development >= 70
        ? 10
        : ($development >= 50
            ? 8
            : ($development >= 30
                ? 6
                : ($development >= 16
                    ? 4
                    : 2)));
$target = null;
foreach ($rules['economy']['incidentTargets']['bandits'] as $id) {
    if ($freshRaid['town']['buildings'][$id]) {
        $target = $id;
        break;
    }
}
$event = [
    'id' => 1,
    'atRun' => $freshRaid['town']['completedRuns'],
    'gangSize' => $riders,
    // Receipts keep service levels: a finished three-stage sheriff serves at level five.
    'sheriffLevel' =>
        $rules['buildings']['sheriff']['serviceLevels'][$freshRaid['town']['buildings']['sheriff']],
    'bankLevel' =>
        $rules['buildings']['bank']['serviceLevels'][$freshRaid['town']['buildings']['bank']],
    'outcome' => 'protected',
    'loss' => 0,
    'seen' => false,
    'targets' => ['mine', ...$target ? [$target] : []],
];
$raidAfter['town']['events'] = ['dusty-trail-visitors' => $event];
$raidAfter['town']['income']['at'] = $moneyClock;
$raidAfter['town']['nextRaidRun'] =
    $freshRaid['town']['completedRuns'] + $rules['economy']['raidIntervalByEra']['frontier'][0];
$raidAfter['integrity']['actions'] = [
    integrityAction(1, 'raid-encounter', [
        'event' => $event,
        'nextRaidRun' => $raidAfter['town']['nextRaidRun'],
        'at' => $moneyClock,
    ]),
];
$raidAnchor = $validator->accept(integrityObject($freshRaid), null, $moneyClock);
$raidEarned = $validator->accept(integrityObject($raidAfter), $raidAnchor, $moneyClock);
$bounty = min($riders, $event['sheriffLevel'] * 2) * $rules['economy']['bountyPerCaptured'];
assertIntegrity(
    SaveIntegrity::receipt($raidEarned)['moneyBudget']['newReservedCoins'] === $bounty &&
        SaveIntegrity::receipt($raidEarned)['moneyBudget']['newGrossCharge'] === $bounty,
    'fresh protected raid creates an accounted bounty entitlement',
);
$raidClaim = integrityData($raidEarned);
$raidClaim['town']['events']['dusty-trail-visitors']['seen'] = true;
$raidClaim['town']['events']['dusty-trail-visitors']['bounty'] = $bounty;
$raidClaim['town']['coins'] += $bounty;
$raidClaim['integrity']['actions'] = [integrityAction(2, 'raid-seen', ['raidId' => 1])];
$raidClaimed = $validator->accept(integrityObject($raidClaim), $raidEarned, $moneyClock);
assertIntegrity(
    SaveIntegrity::receipt($raidClaimed)['moneyBudget']['newGrossCharge'] == 0,
    'accepted new bounty is not charged again when acknowledged',
);
// Finishing a defence while a raid waits to be seen refunds the loss it now prevents.
// Full cover is an even integer division, yet it must replay as the client's 'protected'.
// Each case is the building's stage, the service level it reaches, and the waiting raid;
// a sheriff finishing its third stage serves at level five.
foreach (
    [
        'sheriff' => [
            2,
            5,
            ['gangSize' => 10, 'sheriffLevel' => 2, 'bankLevel' => 5, 'loss' => 15],
        ],
        'fireStation' => [
            2,
            3,
            [
                'kind' => 'workshop-fire',
                'fireStationLevel' => 2,
                'gangSize' => 10,
                'sheriffLevel' => 0,
                'bankLevel' => 0,
                'loss' => 9,
            ],
        ],
    ]
    as $defense => [$level, $served, $raid]
) {
    $levelKey = $defense === 'sheriff' ? 'sheriffLevel' : 'fireStationLevel';
    $start = $freshRaid;
    $start['town']['buildings']['shop'] = 0;
    $start['town']['buildings'][$defense] = $level;
    $start['town']['projects'] = [
        $defense => ['id' => $defense, 'stage' => $level + 1, 'wins' => 2, 'required' => 2],
    ];
    $event = [
        'id' => 1,
        'atRun' => $start['town']['completedRuns'],
        'outcome' => 'stolen',
        'seen' => false,
        'targets' => ['mine'],
        ...$raid,
    ];
    $start['town']['events'] = ['dusty-trail-visitors' => $event];
    $finished = $start;
    $finished['town']['buildings'][$defense] = $level + 1;
    $finished['town']['buildingEras'][$defense] = 'frontier';
    $finished['town']['buildingEraLevels'][$defense] = 0;
    $finished['town']['projects'] = [];
    $finished['town']['coins'] += $raid['loss'];
    $finished['town']['income']['at'] = $moneyClock;
    $finished['town']['events']['dusty-trail-visitors'] = [
        ...$event,
        $levelKey => $served,
        'loss' => 0,
        'outcome' => 'protected',
    ];
    $finished['integrity']['actions'] = [
        integrityAction(1, 'building-finish', [
            'buildingId' => $defense,
            'expectedStage' => $level + 1,
            'at' => $moneyClock,
        ]),
    ];
    $reinforceAnchor = $validator->accept(integrityObject($start), null, $moneyClock);
    $reinforced = $validator->accept(integrityObject($finished), $reinforceAnchor, $moneyClock);
    assertIntegrity(
        $reinforced->town->events->{'dusty-trail-visitors'}->outcome === 'protected',
        $defense . ' completing full cover replays the waiting raid as protected',
    );
}
// Saloon takings, raid sizes and losses, the incident event, the construction run cap
// and incident gates come from the exported catalog (scripts/save-rules.js). A catalog
// without them refuses replay; one with other numbers rejects the game's own uploads.
foreach (
    [
        ['economy', 'saloonIncome'],
        ['economy', 'raid'],
        ['economy', 'banditEvent'],
        ['maxConstructionRuns'],
        ['eras', 'frontier', 'incidentGate'],
    ]
    as $path
) {
    $missing = $rules;
    $node = &$missing;
    foreach (array_slice($path, 0, -1) as $key) {
        $node = &$node[$key];
    }
    unset($node[end($path)]);
    unset($node);
    integrityDenied(
        fn() => (new SaveIntegrity($missing))->accept(integrityProfile($rules, $now), null, $now),
        'save_rules_unsupported',
        'a catalog without ' . implode('.', $path) . ' refuses replay',
    );
}
foreach ($fixtures->fixtures as $fixture) {
    if ($fixture->name === 'saloon collection preserves four offline hours') {
        $saloonFixture = $fixture;
    }
}
$richerSaloon = $rules;
$richerSaloon['economy']['saloonIncome']['rate'] *= 2;
$richerValidator = new SaveIntegrity($richerSaloon);
$saloonStart = $richerValidator->accept(
    $saloonFixture->before,
    null,
    $saloonFixture->baselineServerNow ?? $saloonFixture->serverNow,
);
integrityDenied(
    fn() => $richerValidator->accept(
        $saloonFixture->after,
        $saloonStart,
        $saloonFixture->serverNow,
    ),
    'save_integrity_mismatch',
    'saloon takings follow the exported income rate',
);
$biggerGangs = $rules;
$biggerGangs['economy']['raid']['smallestGang'] = 12;
foreach ($biggerGangs['economy']['raid']['gangSizes'] as &$step) {
    $step['riders'] = 12;
}
unset($step);
$gatedFrontier = $rules;
$gatedFrontier['eras']['frontier']['incidentGate'] = ['railDepot'];
$otherEvent = $rules;
$otherEvent['economy']['banditEvent'] = 'another-trail';
foreach (
    [
        'raid sizes follow the exported gang table' => $biggerGangs,
        'raids wait for an exported incident gate' => $gatedFrontier,
        'raids are saved under the exported event id' => $otherEvent,
    ]
    as $label => $changedRaidRules
) {
    $changedRaid = new SaveIntegrity($changedRaidRules);
    $changedAnchor = $changedRaid->accept(integrityObject($freshRaid), null, $moneyClock);
    integrityDenied(
        fn() => $changedRaid->accept(integrityObject($raidAfter), $changedAnchor, $moneyClock),
        'save_integrity_mismatch',
        $label,
    );
}
// The removed console testing tools left 'testing' receipts in some development and
// preprod saves. Like any receipt the game rules do not know, an unacknowledged one never
// reconciles, whatever the server origin or a leftover SAVE_TESTING_TOOLS flag.
$cheated = integrityData($midAnchor);
$cheated['town']['coins'] += 100000;
$cheated['builderHammers'] = 5;
$cheated['integrity']['actions'] = [
    integrityAction(3, 'testing', ['command' => 'grant', 'at' => $now]),
];
$origin = $_ENV['APP_ORIGIN'] ?? null;
$_ENV['SAVE_TESTING_TOOLS'] = 'true';
foreach (
    ['https://prospecthollow.starbugstone.com', 'https://preprod.prospecthollow.starbugstone.com']
    as $server
) {
    $_ENV['APP_ORIGIN'] = $server;
    integrityDenied(
        fn() => $validator->accept(integrityObject($cheated), $midAnchor, $now),
        'save_rules_unsupported',
        'a testing receipt on ' . $server,
    );
}
unset($_ENV['SAVE_TESTING_TOOLS']);
// An admin override is the recovery path for such a town: it re-baselines the upload
// without replaying it, keeping a puzzle in progress and its credit.
$cheatAnchor = $validator->acceptOverride(integrityObject($cheated), $midAnchor, $now, '');
$cheatReceipt = SaveIntegrity::receipt($cheatAnchor);
assertIntegrity(
    $cheatAnchor->town->coins === 100003 &&
        $cheatAnchor->builderHammers === 5 &&
        $cheatReceipt['status'] === 'baseline' &&
        $cheatReceipt['ackSequence'] === 3,
    'an admin override re-baselines a town with an old testing receipt',
);
$afterCheat = integrityData($cheatAnchor);
$afterCheat['town']['coins'] = 100005;
$afterCheat['continuousRecords'][1] = ['coins' => 5, 'score' => 500];
$afterCheat['integrity']['actions'] = [
    integrityAction(4, 'continuous', [
        'runId' => 1,
        'levelId' => 1,
        'jewels' => 50,
        'score' => 500,
    ]),
];
assertIntegrity(
    $validator->accept(integrityObject($afterCheat), $cheatAnchor, $now)->town->coins === 100005,
    'a puzzle in progress keeps its run and credit across an override baseline',
);
$forged = integrityData($cheatAnchor);
$forged['town']['coins'] += 1;
integrityDenied(
    fn() => $validator->accept(integrityObject($forged), $cheatAnchor, $now),
    'save_integrity_mismatch',
    'direct coin injection after an override baseline',
);
// Cloud history restore and conflict recovery ("Keep preserved save") of a town that owns a
// monument or commissions. The restored save's signed checkpoint carries the landmarks the
// replay protects; one signed before it did takes them from the matching cloud history.
function integrityWithoutLandmarks(object $save): object
{
    $profile = integrityData($save);
    [$body] = explode('.', $profile['integrity']['checkpoint']);
    $payload = json_decode(
        gzuncompress(base64_decode(strtr($body, '-_', '+/'))),
        true,
        64,
        JSON_THROW_ON_ERROR,
    );
    unset($payload['state']['town']['personalisation']);
    $body = rtrim(
        strtr(base64_encode(gzcompress(json_encode($payload, JSON_THROW_ON_ERROR), 6)), '+/', '-_'),
        '=',
    );
    $profile['integrity']['checkpoint'] =
        $body .
        '.' .
        hash_hmac('sha256', 'prospect-hollow:save-checkpoint:v1:' . $body, $_ENV['APP_SECRET']);
    return integrityObject($profile);
}
$landmarkFlows = [
    'optional landmark monument: construction and upgrades',
    'every commission sponsored, the Willowkin Glade opened from the Moon',
];
foreach ($fixtures->fixtures as $fixture) {
    if (!in_array($fixture->name, $landmarkFlows, true)) {
        continue;
    }
    $landmarksOf = fn(object $save) => [
        integrityData($save)['town']['personalisation']['areas'],
        integrityData($save)['town']['personalisation']['areaLevels'],
    ];
    $clock = $fixture->serverNow;
    $starting = $validator->accept($fixture->before, null, $fixture->baselineServerNow ?? $clock);
    $owned = $validator->accept($fixture->after, $starting, $clock);
    $sequence = SaveIntegrity::receipt($owned)['ackSequence'];
    // Another device moves the cloud save on by one journalled puzzle start.
    $ahead = integrityData($owned);
    $ahead['integrity']['actions'] = [
        integrityAction($sequence + 1, 'run-start', [
            'runId' => $ahead['issuedRun'] + 1,
            'mode' => 'normal',
            'levelId' => 1,
            'at' => $clock + 1000,
        ]),
    ];
    $cloud = $validator->reconcile(integrityObject($ahead), $owned, $clock + 1000);
    assertIntegrity(
        SaveIntegrity::receipt($cloud)['ackSequence'] === $sequence + 1 &&
            $landmarksOf($cloud) === $landmarksOf($owned) &&
            $landmarksOf($owned)[0] !== [],
        $fixture->name . ': the cloud save moves past the owned landmarks',
    );
    $older = fn() => json_decode(json_encode($owned), false, 64, JSON_THROW_ON_ERROR);
    $restored = $validator->accept($older(), $cloud, $clock + 2000, true, [
        $cloud,
        $owned,
        $starting,
    ]);
    assertIntegrity(
        $landmarksOf($restored) === $landmarksOf($owned) &&
            SaveIntegrity::receipt($restored)['ackSequence'] === $sequence,
        $fixture->name . ': cloud history restores the town with its landmarks',
    );
    $kept = $validator->accept($older(), $cloud, $clock + 2000, true);
    assertIntegrity(
        $landmarksOf($kept) === $landmarksOf($owned),
        $fixture->name . ': conflict recovery keeps the preserved save with its landmarks',
    );
    $next = $validator->accept(
        json_decode(json_encode($restored), false, 64, JSON_THROW_ON_ERROR),
        $restored,
        $clock + 3000,
    );
    assertIntegrity(
        SaveIntegrity::receipt($next)['status'] === 'tracked' &&
            $landmarksOf($next) === $landmarksOf($owned),
        $fixture->name . ': a normal sync continues from the restored save',
    );
    $raised = integrityData($owned);
    $raised['town']['personalisation']['areas']['meadow'] = ['headframe'];
    $raised['town']['personalisation']['areaLevels']['meadow'] = 1;
    integrityDenied(
        fn() => $validator->accept(integrityObject($raised), $cloud, $clock + 2000, true, [
            $cloud,
            $owned,
        ]),
        'save_integrity_mismatch',
        $fixture->name . ': a restore cannot add a landmark its checkpoint did not sign',
    );
    // A save sealed before checkpoints carried landmarks stores the very checkpoint its
    // client later sends back.
    $legacy = integrityWithoutLandmarks($owned);
    assertIntegrity(
        $landmarksOf(
            $validator->accept($legacy, $cloud, $clock + 2000, true, [$cloud, $legacy]),
        ) === $landmarksOf($owned),
        $fixture->name . ': an older checkpoint recovers its landmarks from the matching history',
    );
    // A restore re-seals another save at the same epoch and sequence: a newer save in
    // history with other landmarks and its own checkpoint must not stand in for this one.
    $reused = integrityData($owned);
    $reused['town']['personalisation']['areas'] = [];
    $reused['town']['personalisation']['areaLevels'] = [];
    $reused['integrity']['checkpoint'] = integrityData(integrityWithoutLandmarks($starting))[
        'integrity'
    ]['checkpoint'];
    assertIntegrity(
        $landmarksOf(
            $validator->accept($legacy, $cloud, $clock + 2000, true, [
                $cloud,
                integrityObject($reused),
                $legacy,
            ]),
        ) === $landmarksOf($owned),
        $fixture->name . ': an older checkpoint takes its landmarks from the save it sealed',
    );
    integrityDenied(
        fn() => $validator->accept($legacy, $cloud, $clock + 2000, true, [$cloud, $starting]),
        'save_integrity_mismatch',
        $fixture->name .
            ': an older checkpoint without matching history cannot vouch for landmarks',
    );
}
// Wins of a replaced copy join the cloud save, each at most once (carryWins). The API and both
// databases are covered in carried-wins.php; these are the edges of what a save remembers.
$winScope = 'carried-wins-town';
/** The journal of a device that won these levels, one after another, since `$base`. */
$winsOn = function (object $base, array $levels, int $firstId = 5000) use ($rules, $now): object {
    $journal = integrityData($base)['integrity'];
    $sequence = $journal['baseSequence'];
    $journal['actions'] = [];
    foreach ($levels as $index => $level) {
        $targets = $rules['levels'][$level];
        $run = ['runId' => $index + 1, 'levelId' => $level, 'at' => $now];
        $journal['actions'][] = [
            'sequence' => ++$sequence,
            'id' => integrityUuid($firstId + $sequence),
            'kind' => 'run-start',
            'data' => $run + ['mode' => 'normal'],
        ];
        $journal['actions'][] = [
            'sequence' => ++$sequence,
            'id' => integrityUuid($firstId + $sequence),
            'kind' => 'victory',
            'data' => $run + [
                'moonstoneVersion' => 2,
                'production' => 2,
                'score' => $targets['chestTarget'] - 1,
                'target' => $targets['chestTarget'],
                'starTarget' => $targets['starScoreTarget'],
                'combo' => 1,
                'elapsedMs' => $targets['speedTargetMs'] + 60000,
                'speedTargetMs' => $targets['speedTargetMs'],
                'jewels' => 30,
                'bonusGems' => 0,
                'comboCounts' => (object) [],
                'multiMatchCounts' => (object) [],
                'chooseRewards' => true,
                'chests' => [['source' => 'completion', 'rewardId' => 'clear-row']],
                'economyVersion' => 3,
                'shopStock' => [],
                'shopVisit' => 0,
            ],
        ];
    }
    return integrityObject($journal);
};
$winBase = $validator->accept(integrityProfile($rules, $now), null, $now, false, [], $winScope);
$carried = $validator->carryWins($winBase, $winsOn($winBase, range(1, 70)), $now + 1000, $winScope);
assertIntegrity(
    $carried['wins'] === array_fill(0, 70, 'added') &&
        count((array) $carried['profile']->records) === 70,
    'a long offline stretch joins the cloud save in full',
);
$remembered = integrityData($carried['profile'])['integrity']['context']['wins'];
assertIntegrity(count($remembered['ids']) === 64, 'the save remembers a bounded number of wins');
$again = $validator->carryWins(
    $carried['profile'],
    $winsOn($winBase, range(1, 70)),
    $now + 2000,
    $winScope,
);
assertIntegrity(
    $again['profile'] === null &&
        array_slice($again['wins'], 0, 6) === array_fill(0, 6, 'unknown') &&
        array_slice($again['wins'], 6) === array_fill(0, 64, 'counted'),
    'a win the save no longer remembers is never added a second time',
);
// The level that both devices completed first keeps the best of both and pays once.
$third = $validator->carryWins(
    $carried['profile'],
    $winsOn($winBase, [1], 7000),
    $now + 2000,
    $winScope,
);
assertIntegrity(
    $third['wins'] === ['unknown'] && $third['profile'] === null,
    'another device behind the remembered wins keeps them in its copy',
);
$one = $validator->carryWins($winBase, $winsOn($winBase, [1]), $now + 1000, $winScope)['profile'];
$both = $validator->carryWins($one, $winsOn($winBase, [1, 2], 7000), $now + 2000, $winScope);
assertIntegrity(
    $both['wins'] === ['best', 'added'] &&
        $both['profile']->town->completedRuns === 2 &&
        $both['profile']->town->coins > $one->town->coins,
    'the same level pays once and the next one is added',
);
// Also the last level, which opens the replays: the cloud's own first completion of it does not
// make the other device's a replay. What that device replays afterwards is one, and pays.
$last = $rules['levelCount'];
$almost = integrityData($winBase);
$almost['records'] = (object) array_fill_keys(range(1, $last - 1), ['score' => 10, 'stars' => 1]);
foreach ([0, 1] as $museum) {
    $almost['town']['buildings']['museum'] = $museum;
    if ($museum) {
        $almost['town']['buildingEras']['museum'] = 'frontier';
    }
    $almost['integrity'] = integrityData(integrityProfile($rules, $now))['integrity'];
    $start = $validator->accept(integrityObject($almost), null, $now, false, [], $winScope);
    $first = $validator->carryWins($start, $winsOn($start, [$last]), $now + 1000, $winScope);
    $second = $validator->carryWins(
        $first['profile'],
        $winsOn($start, [$last, $last, 5], 7000),
        $now + 2000,
        $winScope,
    );
    assertIntegrity(
        $first['wins'] === ['added'] && $second['wins'] === ['best', 'added', 'added'],
        'the last level pays its first completion once, museum ' . $museum,
    );
    $alone = $validator->carryWins(
        $first['profile'],
        $winsOn($start, [$last], 7000),
        $now + 2000,
        $winScope,
    )['profile'];
    assertIntegrity(
        $alone->town->coins === $first['profile']->town->coins &&
            $alone->town->completedRuns === $first['profile']->town->completedRuns,
        'the second first completion moves no balance, museum ' . $museum,
    );
}
// The other device has not opened its chest yet: it waits on, and can be opened once.
$waiting = array_replace(integrityData($winBase), [
    'records' => (object) [1 => ['score' => 10, 'stars' => 1]],
    'issuedRun' => 1,
    'settledRun' => 1,
    'pendingChests' => [
        [
            'id' => '1-completion',
            'runId' => 1,
            'levelId' => 1,
            'economyVersion' => 3,
            'era' => 'frontier',
            'source' => 'completion',
            'items' => [['id' => 'clear-row', 'kind' => 'power', 'quantity' => 1]],
        ],
    ],
    'integrity' => integrityData(integrityProfile($rules, $now))['integrity'],
]);
$waiting = $validator->accept(integrityObject($waiting), null, $now, false, [], $winScope);
$beside = $validator->carryWins($waiting, $winsOn($waiting, [2]), $now + 1000, $winScope);
assertIntegrity(
    $beside['wins'] === ['added'] &&
        $beside['profile']->settledRun === 2 &&
        array_column($beside['profile']->pendingChests, 'id') === ['2-completion'],
    'an unopened chest stays with the save that a win joins',
);
// An older game must not open a save that now holds what it does not know.
$older = integrityData($winBase);
$older['schemaVersion'] = 5;
$older['integrity'] = integrityData(integrityProfile($rules, $now))['integrity'];
$older = $validator->accept(integrityObject($older), null, $now, false, [], $winScope);
assertIntegrity($older->schemaVersion === 5, 'an older save keeps its format until then');
assertIntegrity(
    $validator->carryWins($older, $winsOn($older, [1]), $now + 1000, $winScope)['profile']
        ->schemaVersion === $rules['profileSchemaVersion'],
    'a save that a win joins gets the current format',
);
// Whatever wrote it, and also when a level that both completed only improves its record.
foreach ([2, 3, 4, 5, 6] as $format) {
    $data = integrityData($winBase);
    $data['schemaVersion'] = $format;
    $data['records'] = (object) [1 => ['score' => 10, 'stars' => 1]];
    if ($format < 4) {
        $data['town']['moonstoneVersion'] = 1;
        $data['town']['moonstoneProduction'] = ['progress' => 0, 'charge' => 0];
    }
    if ($format === 2) {
        unset(
            $data['town']['moonstoneVersion'],
            $data['town']['moonstones'],
            $data['town']['moonstonesEarned'],
            $data['town']['moonstoneProduction'],
        );
    }
    $data['integrity'] = integrityData(integrityProfile($rules, $now))['integrity'];
    $data = $validator->accept(integrityObject($data), null, $now, false, [], $winScope);
    $better = $validator->carryWins($data, $winsOn($data, [1]), $now + 1000, $winScope);
    assertIntegrity(
        $better['wins'] === ['best'] &&
            $better['profile']->records->{'1'}->score > 10 &&
            $better['profile']->schemaVersion === $rules['profileSchemaVersion'],
        'a better result joins a save of format ' . $format,
    );
}
// With the museum a repeated level is a replay, which always paid.
$museumTown = integrityData($winBase);
$museumTown['records'] = (object) [1 => ['score' => 10, 'stars' => 1]];
$museumTown['town']['buildings']['museum'] = 1;
$museumTown['town']['buildingEras']['museum'] = 'frontier';
$museumTown['integrity'] = integrityData(integrityProfile($rules, $now))['integrity'];
$museumTown = $validator->accept(integrityObject($museumTown), null, $now, false, [], $winScope);
$replayed = $validator->carryWins($museumTown, $winsOn($museumTown, [1]), $now + 1000, $winScope);
assertIntegrity($replayed['wins'] === ['added'], 'a museum replay joins as a replay');
// A server from before this list wrote in between: what it counted cannot be told apart.
$relisted = function (object $save, ?array $wins): object {
    $data = integrityData($save);
    [$body] = explode('.', $data['integrity']['checkpoint']);
    $payload = json_decode(gzuncompress(base64_decode(strtr($body, '-_', '+/'))), true);
    unset($payload['context']['wins'], $data['integrity']['context']['wins']);
    if ($wins) {
        $payload['context']['wins'] = $data['integrity']['context']['wins'] = $wins;
    }
    $body = rtrim(
        strtr(base64_encode(gzcompress(json_encode($payload, JSON_THROW_ON_ERROR), 6)), '+/', '-_'),
        '=',
    );
    $data['integrity']['checkpoint'] =
        $body .
        '.' .
        hash_hmac('sha256', 'prospect-hollow:save-checkpoint:v1:' . $body, $_ENV['APP_SECRET']);
    return integrityObject($data);
};
$fixture = $fixtures->fixtures[0];
$start = $validator->accept($fixture->before, null, $now, false, [], $winScope);
$upload = integrityData($fixture->after);
$upload['integrity']['checkpoint'] = $start->integrity->checkpoint;
$upload = $validator->accept(integrityObject($upload), $start, $now, false, [], $winScope);
assertIntegrity(
    integrityData($upload)['integrity']['context']['wins']['ids'] === [
        [
            2,
            $fixture->after->integrity->actions[1]->id,
            $fixture->after->integrity->actions[1]->data->runId,
        ],
    ],
    'an uploaded win is remembered',
);
assertIntegrity(
    $validator->carryWins(
        $relisted($upload, null),
        $winsOn($start, [1], 7000),
        $now + 2000,
        $winScope,
    )['wins'] === ['unknown'],
    'a win an older server may have counted is not added',
);
// This server added twenty wins at revision 2, then an older one saved or restored (a rollback):
// whatever that save says, the copies from before it stay out, and the ones after it join.
$twenty = $winsOn($winBase, range(1, 20));
$added = $validator->carryWins($winBase, $twenty, $now + 1000, $winScope)['profile'];
$atRevision = fn(int $revision, ?int $counted) => (new App\SaveIntegrity())->winsCounted(
    $revision,
    $counted,
);
foreach (
    [
        'kept' => $added,
        'restored' => $winBase,
        'restored without a list' => $relisted($winBase, null),
    ]
    as $label => $left
) {
    assertIntegrity(
        $atRevision(3, 2)->carryWins($left, $twenty, $now + 2000, $winScope)['wins'] ===
            array_fill(0, 20, 'unknown'),
        'a rollback in between never makes a win pay twice: ' . $label,
    );
    $data = integrityData($left);
    $data['seenTips'] = ['mine'];
    $forward = $atRevision(3, 2)->reconcile(integrityObject($data), $left, $now + 2000, $winScope);
    assertIntegrity(
        integrityData($forward)['integrity']['context']['wins']['generation'] === 3,
        'the first save after the rollback starts a new list: ' . $label,
    );
    assertIntegrity(
        $atRevision(4, 4)->carryWins($forward, $twenty, $now + 3000, $winScope)['wins'] ===
            array_fill(0, 20, 'unknown'),
        'which still keeps the copies from before it out: ' . $label,
    );
    $fresh = $label === 'kept' ? 21 : 1;
    assertIntegrity(
        $atRevision(4, 4)->carryWins(
            $forward,
            $winsOn($forward, [$fresh], 7000),
            $now + 3000,
            $winScope,
        )['wins'] === ['added'],
        'and takes the wins made since: ' . $label,
    );
}
// What is played after wins were added is new, however far their own journal had counted.
$tip = integrityData($carried['profile']);
$tip['seenTips'] = ['mine'];
$tip = $validator->reconcile(integrityObject($tip), $carried['profile'], $now + 2000, $winScope);
assertIntegrity(
    $validator->carryWins($tip, $winsOn($carried['profile'], [71], 7000), $now + 3000, $winScope)[
        'wins'
    ] === ['added'],
    'a win made after a long stretch joined is new',
);
$rewritten = integrityData($added);
$rewritten['town']['coins'] = 5;
$rewritten = $validator->acceptOverride(
    integrityObject($rewritten),
    $added,
    $now + 2000,
    $winScope,
);
assertIntegrity(
    $validator->carryWins($rewritten, $winsOn($rewritten, [21], 7000), $now + 3000, $winScope)[
        'wins'
    ] === ['added'],
    'a win made after a support edit of such a save is new',
);
// Chests pay and count towards the builder hammer as if the device had synced in time.
$chestTown = function (bool $full, int $without) use ($winBase, $rules, $now, $winScope) {
    $data = integrityData($winBase);
    $data['chestsWithoutBuilderHammer'] = $without;
    if ($full) {
        $data['builderHammers'] = $rules['rewards']['hammerCapacity'];
        foreach ($data['powers'] as $index => $power) {
            $data['powers'][$index]['quantity'] = $rules['rewards']['bonusCapacities'][0];
        }
    }
    $data['integrity'] = integrityData(integrityProfile($rules, $now))['integrity'];
    return (new App\SaveIntegrity())->accept(
        integrityObject($data),
        null,
        $now,
        false,
        [],
        $winScope,
    );
};
/** A win per [roll, pick]; the pick is absent for a chest that was never opened. */
$chestWins = function (object $base, array $chests) use ($winsOn): object {
    $journal = integrityData($winsOn($base, range(1, count($chests))));
    $actions = [];
    $sequence = $journal['baseSequence'];
    foreach ($journal['actions'] as $action) {
        $actions[] = ['sequence' => ++$sequence] + $action;
        if ($action['kind'] !== 'victory') {
            continue;
        }
        $run = $action['data']['runId'];
        $chest = $chests[$run - 1];
        $actions[array_key_last($actions)]['data']['chests'][0]['rewardId'] = $chest[0];
        if (array_key_exists(1, $chest)) {
            $actions[] = [
                'sequence' => ++$sequence,
                'id' => integrityUuid(9000 + $sequence),
                'kind' => 'chest-claim',
                'data' => [
                    'chestId' => $run . '-completion',
                    'runId' => $run,
                    'source' => 'completion',
                    'levelId' => $action['data']['levelId'],
                    'economyVersion' => 3,
                    'selection' => $chest[1],
                    'at' => $action['data']['at'],
                ],
            ];
        }
    }
    return integrityObject(['actions' => $actions] + $journal);
};
$holds = function (object $save): array {
    $data = integrityData($save);
    return [
        $data['town']['coins'],
        $data['builderHammers'],
        $data['chestsWithoutBuilderHammer'],
        $data['powers'],
        $data['pendingChests'],
    ];
};
foreach (
    [
        'a big purse beside full storage' => [true, 0, [['coins', 'coins-big']], 780],
        'a small purse beside full storage' => [true, 0, [['coins', 'coins-small']], 405],
        'coins picked instead of two rolled hammers' => [
            false,
            8,
            [['builder-hammer', 'coins'], ['builder-hammer', 'coins']],
            1060,
        ],
        'a bonus picked instead of coins' => [false, 3, [['coins', 'tnt']], 30],
        'a purse the storage does not offer' => [false, 0, [['tnt', 'coins-big']], 30],
        'a hammer picked beside full storage' => [true, 0, [['coins', 'builder-hammer']], 40],
    ]
    as $label => [$full, $without, $chests, $coins]
) {
    $start = $chestTown($full, $without);
    $journal = $chestWins($start, $chests);
    $upload = integrityData($start);
    $upload['integrity'] = integrityData($journal);
    $synced = (new App\SaveIntegrity())->reconcile(
        integrityObject($upload),
        $start,
        $now + 1000,
        $winScope,
    );
    $joined = $validator->carryWins($start, $journal, $now + 1000, $winScope);
    assertIntegrity(
        array_unique($joined['wins']) === ['added'] &&
            $holds($joined['profile']) === $holds($synced) &&
            $synced->town->coins - $start->town->coins === $coins,
        $label . ': ' . json_encode([$holds($synced), $holds($joined['profile'] ?? $start)]),
    );
}
// Opened on neither device: it gives its roll, as only the last run's chests can wait.
$unopened = $validator->carryWins(
    $chestTown(false, 0),
    $chestWins($chestTown(false, 0), [['tnt']]),
    $now + 1000,
    $winScope,
);
assertIntegrity(
    $holds($unopened['profile'])[3][array_search('tnt', $rules['powers'], true)]['quantity'] ===
        1 && $unopened['profile']->pendingChests === [],
    'an unopened chest gives what it was rolled with',
);
// The cloud save's own promise of a hammer and its storage hold for the next chest.
$promised = $validator->carryWins(
    $chestTown(false, 9),
    $chestWins($winBase, [['tnt', 'tnt']]),
    $now + 1000,
    $winScope,
);
assertIntegrity(
    $promised['wins'] === ['added'] && $promised['profile']->chestsWithoutBuilderHammer === 0,
    'the next chest of the cloud save is its promised hammer',
);
$packed = $validator->carryWins(
    $chestTown(true, 0),
    $chestWins($winBase, [['tnt']]),
    $now + 1000,
    $winScope,
);
assertIntegrity(
    $packed['wins'] === ['added'] &&
        $packed['profile']->town->coins - $winBase->town->coins === 530,
    'a bonus without room in the cloud save becomes coins',
);
// Monuments under construction move on with every added puzzle, and stop when ready.
$site = App\TownPersonalisation::catalog()['areas'][0];
$steps = App\TownPersonalisation::catalog()['monumentProgression']['levels'][0]['puzzles'];
$building = integrityData($winBase);
$building['town']['personalisation'] = [
    'version' => 3,
    'crest' => null,
    'areas' => [$site['id'] => [$site['choices'][0]]],
    'areaLevels' => [$site['id'] => 1],
    'construction' => [$site['id'] => ['level' => 1, 'wins' => 0]],
    'plaques' => (object) [],
];
$building['integrity'] = integrityData(integrityProfile($rules, $now))['integrity'];
$building = $validator->accept(integrityObject($building), null, $now, false, [], $winScope);
foreach ([1 => 1, $steps + 2 => $steps] as $puzzles => $expected) {
    $moved = $validator->carryWins(
        $building,
        $winsOn($building, range(1, $puzzles)),
        $now + 1000,
        $winScope,
    )['profile'];
    assertIntegrity(
        $moved->town->personalisation->construction->{$site['id']}->wins === $expected,
        'a monument moves on by the added puzzles: ' . $puzzles,
    );
}
$old = $relisted($winBase, null);
assertIntegrity(
    $validator->carryWins($old, $winsOn($old, [1]), $now + 2000, $winScope)['wins'] === ['added'],
    'a save from before the list still takes the wins made since',
);
// Support edited the town: its decision stands against copies from before.
$edited = integrityData($one);
$edited['town']['coins'] = 5;
$edited = $validator->acceptOverride(integrityObject($edited), $one, $now + 3000, $winScope);
assertIntegrity(
    $validator->carryWins($edited, $winsOn($winBase, [2], 7000), $now + 4000, $winScope)[
        'wins'
    ] === ['unknown'],
    'an old copy does not change what support decided',
);
assertIntegrity(
    $validator->carryWins($edited, $winsOn($edited, [2], 7000), $now + 4000, $winScope)[
        'wins'
    ] === ['added'],
    'wins made after the support edit join it',
);
if ($origin === null) {
    unset($_ENV['APP_ORIGIN']);
} else {
    $_ENV['APP_ORIGIN'] = $origin;
}
unset($_ENV['SAVE_MONEY_GUARD_MODE']);
echo "Save integrity checks passed ($count assertions).\n";
