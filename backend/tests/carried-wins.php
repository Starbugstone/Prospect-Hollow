<?php
declare(strict_types=1);
require __DIR__ . '/support.php';

/**
 * Two devices win on the same save (docs/backend/save-integrity.md). The first upload stays the
 * cloud save, and the other device's wins are added to it, each exactly once.
 */
$rules = json_decode(file_get_contents(dirname(__DIR__) . '/content/save-rules.json'), true);
// "First victory on level 607 after a finished 606-level campaign", played by the real game.
$fixture = (function () {
    $fixtures = json_decode(file_get_contents(__DIR__ . '/fixtures/integrity-flows.json'));
    foreach ($fixtures->fixtures as $fixture) {
        if (str_starts_with($fixture->name, 'first victory on level 607 ')) {
            return $fixture;
        }
    }
    throw new RuntimeException('The level-607 fixture is missing');
})();
$copy = fn(mixed $value) => json_decode(json_encode($value, JSON_THROW_ON_ERROR));
/** A fresh town of an account, before level 607. */
function campaignTown(array $owner, string $name, int $format = 7): array
{
    global $fixture, $copy;
    $before = $copy($fixture->before);
    $before->schemaVersion = $format;
    $before->integrity->epoch = uuid();
    $before->integrity->clientAt = (int) floor(microtime(true) * 1000);
    $town = callApi(
        'POST',
        'towns',
        ['name' => $name, 'profile' => $before] + townBody($name),
        $owner,
    );
    status(200, $town, 'attach ' . $name);
    return ['town' => $town['data'], 'base' => json_decode($town['response']->getContent())];
}
/** The journal of a device that won these levels, one after another, since `$base`. */
function wonOn(object $base, array $levels, array $changes = []): object
{
    global $fixture, $rules, $copy;
    $journal = $copy($base->profile->integrity);
    $sequence = $journal->baseSequence;
    $journal->clientAt = (int) floor(microtime(true) * 1000);
    $journal->actions = [];
    foreach ($levels as $index => $level) {
        foreach ($copy($fixture->after->integrity->actions) as $action) {
            $action->sequence = ++$sequence;
            $action->id = uuid();
            $action->data->at = $journal->clientAt;
            $action->data->levelId = $level;
            $action->data->runId = $index + 1;
            if ($action->kind === 'chest-claim') {
                $action->data->chestId = $index + 1 . '-score';
            }
            if ($action->kind === 'victory') {
                $targets = $rules['levels'][$level];
                $action->data->target = $targets['chestTarget'];
                $action->data->starTarget = $targets['starScoreTarget'];
                $action->data->speedTargetMs = $targets['speedTargetMs'];
                $action->data->score = $targets['chestTarget'];
                foreach ($changes as $key => $value) {
                    $action->data->$key = $value;
                }
            }
            $journal->actions[] = $action;
        }
    }
    return $journal;
}
/** The whole save of the device that won level 607 as in the fixture. */
function wonSave(object $base): object
{
    global $fixture, $copy;
    $after = $copy($fixture->after);
    $after->integrity = wonOn($base, [607]);
    return $after;
}
$put = fn(array $owner, string $id, int $revision, object $profile, string $path = '') => callApi(
    'PUT',
    'towns/' . $id . $path,
    ['baseRevision' => $revision, 'uploadId' => uuid(), 'profile' => $profile],
    $owner,
);
$carry = fn(array $owner, string $id, int $revision, object $journal) => callApi(
    'PUT',
    'towns/' . $id . '/wins',
    ['baseRevision' => $revision, 'integrity' => $journal],
    $owner,
);
$archived = fn(string $id) => (int) $db
    ->get()
    ->fetchOne('SELECT COUNT(*) FROM town_history WHERE town_id=?', [$id]);

try {
    $owner = account();
    ['town' => $town, 'base' => $base] = campaignTown($owner, 'Twice Won');
    $id = $town['townId'];

    // The first device wins level 607 and uploads. The second one won 607 and 608 meanwhile.
    $first = wonSave($base);
    $saved = status(200, $put($owner, $id, 1, $first), 'the first win is uploaded');
    check(isset($saved['profile']['records'][607]), 'level 607 is in the cloud');
    $second = wonOn($base, [607, 608], ['score' => 60000]);
    $conflict = status(409, $carry($owner, $id, 1, $second), 'an older revision is refused');
    check(
        $conflict['code'] === 'save_conflict' && $conflict['cloud']['revision'] === 2,
        'the refusal brings the save to add the wins to',
    );
    $joined = status(200, $carry($owner, $id, 2, $second), 'the second device adds its wins');
    check($joined['wins'] === ['best', 'added'], '607 was won twice, 608 once');
    $profile = $joined['profile'];
    check(
        $joined['revision'] === 3 && $archived($id) === 2,
        'the save it was added to stays in the history',
    );
    check(
        isset($profile['records'][607], $profile['records'][608]) &&
            $profile['records'][607]['score'] === 60000,
        'both levels are complete and 607 keeps its best score',
    );
    $paid = $profile['town']['coins'] - $saved['profile']['town']['coins'];
    // One win pays its mining and the coin chest that its own device opened.
    $mined = 217 * $rules['levels'][608]['miningMultiplier'];
    check(
        $paid > $mined &&
            $paid < 2 * $mined + 100000 &&
            $paid < 2 * $saved['profile']['town']['coins'],
        'only level 608 paid (' . $paid . ')',
    );
    check(
        $profile['town']['completedRuns'] === $saved['profile']['town']['completedRuns'] + 1,
        'construction counts level 608 only',
    );
    check($profile['pendingChests'] === [], 'no chest waits that was already opened');

    // Asking again, a lost reply and the first device's own old copy all change nothing.
    foreach (
        ['a repeat' => $second, 'the first device' => $first->integrity]
        as $label => $journal
    ) {
        $again = status(200, $carry($owner, $id, 3, $journal), $label);
        check(
            array_unique($again['wins']) === ['counted'] &&
                $again['revision'] === 3 &&
                $again['profile'] === $joined['profile'] &&
                $archived($id) === 2,
            $label . ' adds nothing',
        );
    }
    // The device plays on from the joined save, and its upload counts no win twice either.
    $current = json_decode(callApi('GET', 'towns/' . $id, null, $owner)['response']->getContent());
    $next = $copy($current->profile);
    $next->seenTips = ['mine'];
    $played = status(200, $put($owner, $id, 3, $next), 'play goes on from the joined save');
    check(
        $played['profile']['town']['coins'] === $profile['town']['coins'] &&
            status(200, $carry($owner, $id, 4, $second), 'a repeat after more play')['wins'] === [
                'counted',
                'counted',
            ],
        'the counted wins stay known after another upload',
    );

    // A restore goes back on purpose: wins from before it never return by themselves.
    $restored = status(
        200,
        $put($owner, $id, 4, $base->profile, '/resolve'),
        'the save from before both wins is restored',
    );
    check(!isset($restored['profile']['records'][607]), 'the restore undid level 607');
    $late = status(200, $carry($owner, $id, 5, $second), 'an old copy after a restore');
    check(
        $late['wins'] === ['unknown', 'unknown'] &&
            $late['revision'] === 5 &&
            !isset($late['profile']['records'][607]),
        'an old copy cannot bring back what the restore undid',
    );

    // Not anybody's town, not any journal.
    $stranger = account();
    status(404, $carry($stranger, $id, 5, $second), 'another account');
    status(401, $carry([], $id, 5, $second), 'nobody');
    ['town' => $other, 'base' => $otherBase] = campaignTown($owner, 'Other Town');
    foreach (
        [
            'a journal of another town' => $second,
            'an edited checkpoint' => (function () use ($otherBase) {
                $journal = wonOn($otherBase, [607]);
                $journal->checkpoint = 'A' . substr($journal->checkpoint, 1);
                return $journal;
            })(),
        ]
        as $label => $journal
    ) {
        $refused = status(200, $carry($owner, $other['townId'], 1, $journal), $label);
        check(
            array_unique($refused['wins']) === ['unknown'] && $refused['revision'] === 1,
            $label . ' adds nothing',
        );
    }
    $locked = status(200, $carry($owner, $other['townId'], 1, wonOn($otherBase, [609])), 'locked');
    check(
        $locked['wins'] === ['refused'] && $locked['revision'] === 1,
        'a level that is still locked is not added',
    );
    status(
        422,
        callApi('PUT', 'towns/' . $id . '/wins', ['baseRevision' => 5], $owner),
        'no journal',
    );

    // A shared town shows its new building state to visitors at once.
    status(
        200,
        callApi(
            'PATCH',
            'towns/' . $other['townId'] . '/settings',
            ['baseRevision' => 1, 'name' => 'Other Town', 'isPublic' => true],
            $owner,
        ),
        'the other town is listed',
    );
    $listed = status(200, $carry($owner, $other['townId'], 1, wonOn($otherBase, [607])), 'listed');
    check($listed['wins'] === ['added'], 'a listed town takes the win');
    $row = $db->get()->fetchAssociative('SELECT * FROM towns WHERE id=?', [$other['townId']]);
    check(
        json_decode($row['appearance']) ==
            json_decode(
                $public->projection(json_decode($row['profile']), $row['name'], $row['public_id']),
            ),
        'the shared view follows the joined save',
    );

    // A tab that still ran 1.3.x saved first: its save has no room for level 607 in its format.
    $twoTowns = account();
    ['town' => $old, 'base' => $oldBase] = campaignTown($twoTowns, 'Old Format', 5);
    check($old['profile']['schemaVersion'] === 5, 'the older game saved its own format');
    $raised = status(200, $carry($twoTowns, $old['townId'], 1, wonOn($oldBase, [607])), 'raised');
    check(
        $raised['wins'] === ['added'] &&
            isset($raised['profile']['records'][607]) &&
            $raised['profile']['schemaVersion'] === $rules['profileSchemaVersion'],
        'level 607 raises the format, so the older game cannot drop it',
    );

    // The first device still shows its chest: the other win joins, and the chest opens once.
    ['town' => $shown, 'base' => $shownBase] = campaignTown($twoTowns, 'Chest Waits');
    $winning = wonSave($shownBase);
    $claims = array_filter(
        $winning->integrity->actions,
        fn($action) => $action->kind === 'chest-claim',
    );
    $winning->integrity->actions = array_slice(
        $winning->integrity->actions,
        0,
        array_key_first($claims),
    );
    $waiting = status(200, $put($twoTowns, $shown['townId'], 1, $winning), 'a win with a chest');
    check(count($waiting['profile']['pendingChests']) === 1, 'its chest is not opened yet');
    $beside = status(
        200,
        $carry($twoTowns, $shown['townId'], 2, wonOn($shownBase, [607, 608])),
        'beside a chest',
    );
    check(
        $beside['wins'] === ['best', 'added'] &&
            $beside['profile']['pendingChests'][0]['items'] ===
                $waiting['profile']['pendingChests'][0]['items'] &&
            $beside['profile']['pendingChests'][0]['runId'] === $beside['profile']['settledRun'],
        'the unopened chest moves along with the save',
    );
    $save = json_decode(
        callApi('GET', 'towns/' . $shown['townId'], null, $twoTowns)['response']->getContent(),
    )->profile;
    $claim = $copy(array_values($claims)[0]);
    $claim->sequence = $save->integrity->baseSequence + 1;
    $claim->id = uuid();
    $claim->data->chestId = $save->pendingChests[0]->id;
    $claim->data->runId = $save->settledRun;
    $save->integrity->actions = [$claim];
    $claimed = status(200, $put($twoTowns, $shown['townId'], 3, $save), 'the chest is opened');
    check(
        $claimed['profile']['pendingChests'] === [] &&
            $claimed['profile']['town']['coins'] > $beside['profile']['town']['coins'],
        'the chest that moved along still opens',
    );

    // The site rolls back to a release from before the list, which restores the first save, and
    // comes forward again. The device that never heard its answer asks once more.
    ['town' => $rolled, 'base' => $rolledBase] = campaignTown($twoTowns, 'Rolled Back');
    $id = $rolled['townId'];
    $lost = wonOn($rolledBase, [607]);
    $counted = status(200, $carry($twoTowns, $id, 1, $lost), 'the win is added before');
    check($counted['wins'] === ['added'], 'the win joined before the rollback');
    $row = $db->get()->fetchAssociative('SELECT * FROM towns WHERE id=?', [$id]);
    check((int) $row['wins_revision'] === 2, 'the save is marked as one that counts wins');
    $before = $db
        ->get()
        ->fetchOne('SELECT profile FROM town_history WHERE town_id=? AND revision=1', [$id]);
    // An older restore keeps the honours earned since, and knows neither the list nor the marker.
    $older = json_decode($before);
    $older->honours = json_decode($row['profile'])->honours;
    App\SaveService::archive($db->get(), $row);
    $db->get()->update('towns', ['profile' => json_encode($older), 'revision' => 3], ['id' => $id]);
    $again = status(200, $carry($twoTowns, $id, 3, $lost), 'the same win after the rollback');
    check(
        $again['wins'] === ['unknown'] &&
            $again['revision'] === 3 &&
            !isset($again['profile']['records'][607]),
        'a win undone by an older release does not come back by itself',
    );
    $now3 = json_decode(callApi('GET', 'towns/' . $id, null, $twoTowns)['response']->getContent());
    $play = $copy($now3->profile);
    $play->seenTips = ['mine'];
    status(200, $put($twoTowns, $id, 3, $play), 'play goes on after the rollback');
    check(
        status(200, $carry($twoTowns, $id, 4, $lost), 'once more')['wins'] === ['unknown'],
        'nor after the next save',
    );
    $now4 = json_decode(callApi('GET', 'towns/' . $id, null, $twoTowns)['response']->getContent());
    check(
        status(200, $carry($twoTowns, $id, 4, wonOn($now4, [607])), 'a new win')['wins'] === [
            'added',
        ],
        'a win made since then joins as usual',
    );
    // A town saved before this release has no marker, and the first device that asks is heard.
    ['town' => $first13, 'base' => $first13Base] = campaignTown(
        $earlier = account(),
        'From Before',
    );
    $db->get()->update('towns', ['wins_revision' => null], ['id' => $first13['townId']]);
    check(
        status(200, $carry($earlier, $first13['townId'], 1, wonOn($first13Base, [607])), 'first')[
            'wins'
        ] === ['added'],
        'a save from before the marker still takes the wins made since',
    );

    // Both of a device's tabs, or a retry that crosses its first request, ask at the same time.
    ['town' => $busy, 'base' => $busyBase] = campaignTown($owner, 'Busy Town');
    $wins = wonOn($busyBase, [607, 608]);
    $db->get()->close();
    $children = [];
    for ($i = 0; $i < 4; $i++) {
        $pid = pcntl_fork();
        if ($pid === 0) {
            $database = new App\Database();
            $auth2 = new App\Auth($database);
            $pub = new App\PublicTown($database, $auth2);
            $api = new App\ApiController(
                $auth2,
                new App\SaveService($database, $auth2, $pub),
                $pub,
                $database,
            );
            $revision = 1;
            do {
                $result = $carry($owner, $busy['townId'], $revision, $wins);
                $revision = $result['data']['cloud']['revision'] ?? 0;
            } while ($result['status'] === 409);
            exit(
                match ($result['data']['wins'] ?? null) {
                    ['added', 'added'] => 0,
                    ['counted', 'counted'] => 10,
                    default => 20,
                }
            );
        }
        $children[] = $pid;
    }
    $codes = [];
    foreach ($children as $pid) {
        pcntl_waitpid($pid, $exit);
        $codes[] = pcntl_wexitstatus($exit);
    }
    sort($codes);
    check($codes === [0, 10, 10, 10], 'one request adds the wins, the others find them counted');
    $end = status(200, callApi('GET', 'towns/' . $busy['townId'], null, $owner), 'busy town');
    check(
        $end['revision'] === 2 &&
            $end['profile']['town']['completedRuns'] ===
                $busy['profile']['town']['completedRuns'] + 2,
        'concurrent requests pay each win once',
    );
    echo "Carried win checks passed ($count assertions).\n";
} finally {
    cleanup();
}
