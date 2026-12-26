<?php
declare(strict_types=1);
namespace App;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;

/** Admin views of players and towns, and the audited support and moderation actions. */
final class AdminService
{
    public const PAGE = 25;
    public function __construct(
        private Database $database,
        private AdminAuth $admins,
        private SaveService $saves,
        private PublicTown $public,
    ) {}

    /** Live saves are read this many at a time, so MySQL never buffers them all. */
    private const TOWN_BATCH = 20;
    /**
     * Stats of every live town matching `$where`, keyed by owner, in id order: a page of
     * profiles at a time, each decoded alone.
     * @param list<mixed> $params
     * @param array<int, ArrayParameterType> $types
     * @return \Generator<string, array<string, mixed>>
     */
    private static function townStats(
        Connection $db,
        string $where,
        array $params = [],
        array $types = [],
    ): \Generator {
        $after = '';
        do {
            $rows = $db->fetchAllAssociative(
                'SELECT id,player_id,profile FROM towns WHERE deleted_at IS NULL AND ' .
                    $where .
                    ' AND id>? ORDER BY id LIMIT ' .
                    self::TOWN_BATCH,
                [...$params, $after],
                $types,
            );
            $read = count($rows);
            foreach ($rows as $index => $row) {
                $after = $row['id'];
                $owner = $row['player_id'];
                $stats = self::stats(self::decode($row['profile']));
                // Each profile leaves memory once its stats are taken.
                unset($rows[$index], $row);
                yield $owner => $stats;
            }
        } while ($read === self::TOWN_BATCH);
    }
    private static function decode(?string $json): mixed
    {
        try {
            return json_decode((string) $json, false, 64, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            return null;
        }
    }
    // Campaign progress read from a save. Gameplay rules stay in the client; these are counts.
    public static function stats(mixed $save): array
    {
        $records = is_object($save->records ?? null) ? get_object_vars($save->records) : [];
        $levels = 0;
        $stars = 0;
        $score = 0;
        $highest = 0;
        foreach ($records as $id => $record) {
            if (
                !is_object($record) ||
                !is_int($record->stars ?? null) ||
                $record->stars < 1 ||
                $record->stars > 3
            ) {
                continue;
            }
            $levels++;
            $stars += $record->stars;
            $highest = max($highest, (int) $id);
            if (is_int($record->score ?? null) || is_float($record->score ?? null)) {
                $score += max(0, $record->score);
            }
        }
        return SaveService::summary($save) + [
            'levels' => $levels,
            'stars' => $stars,
            'score' => (int) min($score, JsonNumber::MAX_SAFE_INTEGER),
            'highestLevel' => $highest,
        ];
    }
    private static function time(mixed $at): ?int
    {
        return $at === null ? null : (int) $at;
    }
    public static function page(array $query): int
    {
        $page = filter_var($query['page'] ?? '1', FILTER_VALIDATE_INT, [
            'options' => ['min_range' => 1, 'max_range' => 100000],
        ]);
        if (!$page) {
            throw new ApiError(422, 'Invalid page.');
        }
        return $page;
    }
    private static function search(array $query): string
    {
        return mb_strtolower(trim((string) ($query['q'] ?? '')));
    }
    private static function like(string $text): string
    {
        return '%' . addcslashes($text, '%_\\') . '%';
    }
    private static function activity(array $row): array
    {
        return [
            'lastSeenAt' => self::time($row['seen_at']),
            'lastSignInAt' => self::time($row['signed_in_at']),
            'signIns' => (int) ($row['sign_ins'] ?? 0),
            'ip' => $row['ip'],
            'agent' => $row['agent'],
            'platform' => $row['platform'],
        ];
    }
    private static function town(Connection $db, array $row): array
    {
        return [
            'id' => $row['id'],
            'name' => $row['name'],
            'revision' => (int) $row['revision'],
            'savedAt' => (int) $row['saved_at'],
            'isPublic' => (bool) $row['listed'],
            'publicId' => $row['public_id'],
            'deletedAt' => self::time($row['deleted_at']),
            // The latest upload the save protection rejected since the last accepted save.
            'syncBlockedAt' =>
                $row['sync_blocked_at'] === null
                    ? null
                    : intdiv((int) $row['sync_blocked_at'], 1000),
            // Repeated corrections in the player's favour: worth a look, never a penalty.
            'syncReview' => (bool) ($row['sync_review'] ?? false),
        ] +
            (isset($row['email'])
                ? ['owner' => ['id' => $row['player_id'], 'email' => $row['email']]]
                : []) +
            (array_key_exists('profile', $row)
                ? ['stats' => self::stats(self::decode($row['profile']))]
                : []);
    }

    public function overview(): array
    {
        $db = $this->database->get();
        $now = time();
        $today = intdiv($now, 86400);
        $count = fn(string $sql, array $params = []) => (int) $db->fetchOne($sql, $params);
        $players = [
            'total' => $count('SELECT COUNT(*) FROM players'),
            'online' => $count('SELECT COUNT(*) FROM player_activity WHERE seen_at>=?', [
                $now - 300,
            ]),
            'signedIn' => $count(
                'SELECT COUNT(DISTINCT player_id) FROM sessions WHERE expires_at>?',
                [$now],
            ),
        ];
        foreach (['day' => 1, 'week' => 7, 'month' => 30] as $key => $days) {
            $players['new'][$key] = $count('SELECT COUNT(*) FROM players WHERE created_at>=?', [
                $now - $days * 86400,
            ]);
            $players['active'][$key] = $count(
                'SELECT COUNT(*) FROM player_activity WHERE seen_at>=?',
                [$now - $days * 86400],
            );
        }
        $players['platforms'] = [];
        foreach (
            $db->fetchAllAssociative(
                'SELECT platform,COUNT(*) AS n FROM player_activity WHERE seen_at>=? GROUP BY platform',
                [$now - 30 * 86400],
            )
            as $row
        ) {
            $players['platforms'][$row['platform'] ?? 'unknown'] = (int) $row['n'];
        }
        // Thirty UTC days, oldest first. Active days are recorded from this release onward.
        $daily = [];
        for ($day = $today - 29; $day <= $today; $day++) {
            $daily[$day] = ['day' => $day * 86400, 'signups' => 0, 'active' => 0];
        }
        foreach (
            $db->fetchFirstColumn('SELECT created_at FROM players WHERE created_at>=?', [
                ($today - 29) * 86400,
            ])
            as $at
        ) {
            if (isset($daily[($day = intdiv((int) $at, 86400))])) {
                $daily[$day]['signups']++;
            }
        }
        foreach (
            $db->fetchAllAssociative(
                'SELECT day,COUNT(*) AS n FROM activity_days WHERE day>=? GROUP BY day',
                [$today - 29],
            )
            as $row
        ) {
            if (isset($daily[(int) $row['day']])) {
                $daily[(int) $row['day']]['active'] = (int) $row['n'];
            }
        }
        $eras = array_fill_keys(PublicTown::schema()['eras'], 0);
        $levels = [];
        foreach (self::townStats($db, '1=1') as $stats) {
            $eras[$stats['era']] = ($eras[$stats['era']] ?? 0) + 1;
            $levels[] = $stats['levels'];
        }
        return [
            'players' => $players,
            'daily' => array_values($daily),
            'towns' => [
                'total' => count($levels),
                'public' => $count(
                    'SELECT COUNT(*) FROM towns WHERE listed=1 AND deleted_at IS NULL',
                ),
                'deleted' => $count('SELECT COUNT(*) FROM towns WHERE deleted_at IS NOT NULL'),
                'eras' => array_map(
                    fn($era, $towns) => ['era' => $era, 'towns' => $towns],
                    array_keys($eras),
                    $eras,
                ),
                'levels' => $levels,
            ],
        ];
    }

    public function players(array $query): array
    {
        $page = self::page($query);
        $q = self::search($query);
        $db = $this->database->get();
        $order = match ($query['sort'] ?? 'seen') {
            'seen' => '(a.seen_at IS NULL),a.seen_at DESC,p.id',
            'created' => 'p.created_at DESC,p.id',
            'email' => 'p.email,p.id',
            default => throw new ApiError(422, 'Invalid sort.'),
        };
        [$where, $params] =
            $q === '' ? ['1=1', []] : ['(p.email LIKE ? OR p.id=?)', [self::like($q), $q]];
        $total = (int) $db->fetchOne('SELECT COUNT(*) FROM players p WHERE ' . $where, $params);
        $rows = $db->fetchAllAssociative(
            'SELECT p.id,p.email,p.created_at,a.seen_at,a.signed_in_at,a.sign_ins,a.ip,a.agent,a.platform,(SELECT COUNT(*) FROM sessions s WHERE s.player_id=p.id AND s.expires_at>?) AS sessions FROM players p LEFT JOIN player_activity a ON a.player_id=p.id WHERE ' .
                $where .
                ' ORDER BY ' .
                $order .
                ' LIMIT ' .
                self::PAGE .
                ' OFFSET ' .
                ($page - 1) * self::PAGE,
            [time(), ...$params],
        );
        $towns = [];
        if ($rows) {
            foreach (
                self::townStats(
                    $db,
                    'player_id IN (?)',
                    [array_column($rows, 'id')],
                    [ArrayParameterType::STRING],
                )
                as $player => $stats
            ) {
                $towns[$player][] = $stats;
            }
        }
        $rank = array_flip(PublicTown::schema()['eras']);
        return [
            'total' => $total,
            'page' => $page,
            'pageSize' => self::PAGE,
            'players' => array_map(function ($row) use ($towns, $rank) {
                $owned = $towns[$row['id']] ?? [];
                usort($owned, fn($a, $b) => ($rank[$b['era']] ?? -1) <=> ($rank[$a['era']] ?? -1));
                return [
                    'id' => $row['id'],
                    'email' => $row['email'],
                    'createdAt' => (int) $row['created_at'],
                    'sessions' => (int) $row['sessions'],
                    'towns' => count($owned),
                    'bestEra' => $owned[0]['era'] ?? null,
                    'levels' => $owned ? max(array_column($owned, 'levels')) : 0,
                ] + self::activity($row);
            }, $rows),
        ];
    }
    private function playerRow(string $id): array
    {
        $row = $this->database
            ->get()
            ->fetchAssociative(
                'SELECT p.*,a.seen_at,a.signed_in_at,a.sign_ins,a.ip,a.agent,a.platform FROM players p LEFT JOIN player_activity a ON a.player_id=p.id WHERE p.id=?',
                [$id],
            );
        if (!$row) {
            throw new ApiError(404, 'No player has that ID.');
        }
        return $row;
    }
    public function player(string $id): array
    {
        $row = $this->playerRow($id);
        $db = $this->database->get();
        $now = time();
        return [
            'player' =>
                [
                    'id' => $row['id'],
                    'email' => $row['email'],
                    'createdAt' => (int) $row['created_at'],
                    'activeDays' => (int) $db->fetchOne(
                        'SELECT COUNT(*) FROM activity_days WHERE player_id=? AND day>?',
                        [$id, intdiv($now, 86400) - 30],
                    ),
                    // Every player distinction: held (with the time step), removed or not.
                    'distinctions' => PlayerDistinctions::load()->states($db, $id, $now * 1000),
                ] + self::activity($row),
            'sessions' => array_map(
                fn($s) => [
                    'createdAt' => (int) $s['created_at'],
                    'expiresAt' => (int) $s['expires_at'],
                ],
                $db->fetchAllAssociative(
                    'SELECT created_at,expires_at FROM sessions WHERE player_id=? AND expires_at>? ORDER BY created_at DESC',
                    [$id, $now],
                ),
            ),
            'towns' => array_map(
                fn($t) => self::town($db, $t),
                $db->fetchAllAssociative(
                    'SELECT t.id,t.player_id,t.name,t.revision,t.saved_at,t.listed,t.public_id,t.deleted_at,' .
                        SyncRejections::BLOCKED_AT .
                        ' AS sync_blocked_at,' .
                        SyncRejections::REVIEW .
                        ' AS sync_review,t.profile FROM towns t WHERE t.player_id=? ORDER BY (t.deleted_at IS NOT NULL),t.name,t.id',
                    [$id],
                ),
            ),
        ];
    }
    // Gives a player distinction (an event now, or one removed earlier) or removes one, for
    // example from a cheater. Removal hides it on the account and every showcase.
    public function setDistinction(
        string $actor,
        string $id,
        string $distinction,
        bool $held,
    ): array {
        return $this->database
            ->get()
            ->transactional(function ($db) use ($actor, $id, $distinction, $held) {
                if (!$db->fetchOne('SELECT id FROM players WHERE id=? FOR UPDATE', [$id])) {
                    throw new ApiError(404, 'No player has that ID.');
                }
                $distinctions = PlayerDistinctions::load();
                if ($distinctions->kind($distinction) === null) {
                    throw new ApiError(404, 'No player distinction has that ID.');
                }
                $changed = $held
                    ? $distinctions->grant($db, $distinction, $id)
                    : $distinctions->revoke($db, $distinction, $id);
                if ($changed) {
                    $this->admins->audit(
                        $actor,
                        $held ? 'distinction_granted' : 'distinction_removed',
                        $id,
                        $distinction,
                    );
                }
                return [
                    'changed' => $changed,
                    'distinctions' => $distinctions->states($db, $id, time() * 1000),
                ];
            });
    }
    // Ends every device session and unused sign-in link; the player's saves are untouched.
    public function signOutPlayer(string $actor, string $id): array
    {
        return $this->database->get()->transactional(function ($db) use ($actor, $id) {
            $player = $db->fetchAssociative('SELECT * FROM players WHERE id=? FOR UPDATE', [$id]);
            if (!$player) {
                throw new ApiError(404, 'No player has that ID.');
            }
            $sessions = $db->delete('sessions', ['player_id' => $id]);
            $db->delete('login_intents', ['email' => $player['email']]);
            $this->admins->audit($actor, 'player_signed_out', $id, $sessions . ' session(s)');
            return ['sessions' => $sessions];
        });
    }
    public function deletePlayer(string $actor, string $id, array $body): array
    {
        SaveService::keys($body, ['confirmation']);
        return $this->database->get()->transactional(function ($db) use ($actor, $id, $body) {
            $player = $db->fetchAssociative('SELECT * FROM players WHERE id=? FOR UPDATE', [$id]);
            if (!$player) {
                throw new ApiError(404, 'No player has that ID.');
            }
            if (($body['confirmation'] ?? null) !== $player['email']) {
                throw new ApiError(422, 'Type the player’s email to confirm deletion.');
            }
            $this->saves->eraseAccount($db, $player);
            // The log keeps only the ID: the deleted email must not outlive the account.
            $this->admins->audit($actor, 'player_deleted', $id);
            return ['ok' => true];
        });
    }

    public function towns(array $query): array
    {
        $page = self::page($query);
        $q = self::search($query);
        $db = $this->database->get();
        $where = [
            match ($query['filter'] ?? 'live') {
                'live' => 't.deleted_at IS NULL',
                'public' => 't.listed=1 AND t.deleted_at IS NULL',
                'deleted' => 't.deleted_at IS NOT NULL',
                'blocked' => 't.deleted_at IS NULL AND ' .
                    SyncRejections::BLOCKED_AT .
                    ' IS NOT NULL',
                'review' => 't.deleted_at IS NULL AND ' . SyncRejections::REVIEW . '=1',
                default => throw new ApiError(422, 'Invalid filter.'),
            },
        ];
        $params = [];
        if ($q !== '') {
            $where[] = '(LOWER(t.name) LIKE ? OR p.email LIKE ? OR t.id=? OR t.public_id=?)';
            array_push($params, self::like($q), self::like($q), $q, $q);
        }
        $from = 'FROM towns t JOIN players p ON p.id=t.player_id WHERE ' . implode(' AND ', $where);
        $total = (int) $db->fetchOne('SELECT COUNT(*) ' . $from, $params);
        $rows = $db->fetchAllAssociative(
            'SELECT t.id,t.name,t.player_id,p.email,t.revision,t.saved_at,t.listed,t.public_id,t.deleted_at,' .
                SyncRejections::BLOCKED_AT .
                ' AS sync_blocked_at,' .
                SyncRejections::REVIEW .
                ' AS sync_review,t.profile ' .
                $from .
                ' ORDER BY t.saved_at DESC,t.id LIMIT ' .
                self::PAGE .
                ' OFFSET ' .
                ($page - 1) * self::PAGE,
            $params,
        );
        $visitors = Honours::visitorCounts($db, array_column($rows, 'id'));
        return [
            'total' => $total,
            'page' => $page,
            'pageSize' => self::PAGE,
            'towns' => array_map(
                fn($row) => self::town($db, $row) + ['uniqueVisitors' => $visitors[$row['id']]],
                $rows,
            ),
        ];
    }
    public function townDetail(string $id): array
    {
        $db = $this->database->get();
        $row = $db->fetchAssociative(
            'SELECT t.*,' .
                SyncRejections::BLOCKED_AT .
                ' AS sync_blocked_at,' .
                SyncRejections::REVIEW .
                ' AS sync_review,p.email,a.seen_at AS owner_seen_at,s.collected_at AS saloon_at,g.name AS guest_name,g.visited_at AS guest_at FROM towns t JOIN players p ON p.id=t.player_id LEFT JOIN player_activity a ON a.player_id=t.player_id LEFT JOIN saloon_collections s ON s.town_id=t.id LEFT JOIN town_guests g ON g.town_id=t.id WHERE t.id=?',
            [$id],
        );
        if (!$row) {
            throw new ApiError(404, 'No town has that ID.');
        }
        $profile = self::decode($row['profile']);
        $social = Honours::social($db, 'id', $id);
        // The same appearance projection a share link renders, built even for private towns.
        try {
            $appearance = json_decode(
                $this->public->projection($profile, $row['name'], $row['public_id']),
            );
        } catch (\Throwable) {
            $appearance = null;
        }
        $integrity = new SaveIntegrity();
        $state = $profile instanceof \stdClass ? $integrity->comparable($profile) : null;
        return [
            'town' => self::town($db, $row) + [
                'uniqueVisitors' => $social('visitors'),
                'townsVisited' => $social('travels'),
                'saloonCollectedAt' => self::time($row['saloon_at']),
                'ownerSeenAt' => self::time($row['owner_seen_at']),
                // The owner's player distinctions (milliseconds), for the showcase slot.
                'ownerDistinctions' =>
                    (object) (PlayerDistinctions::load()->received(
                        $db,
                        [$row['player_id']],
                        time() * 1000,
                    )[$row['player_id']] ?? []),
                'guest' =>
                    $row['guest_name'] === null
                        ? null
                        : ['name' => $row['guest_name'], 'at' => (int) $row['guest_at']],
            ],
            'appearance' => $appearance,
            'profile' => $profile,
            // What support can correct (see correctTown), with powers by ID; null when unreadable.
            'inventory' =>
                $state === null
                    ? null
                    : [
                        'coins' => $state['town']['coins'],
                        'builderHammers' => $state['builderHammers'],
                        'powers' => (object) $state['powers'],
                        'limits' => [
                            'coins' => self::MAX_COINS,
                            'builderHammers' => self::MAX_GRANTED_HAMMERS,
                            'powers' => $integrity->bonusCapacity($state),
                        ],
                    ],
            'syncRejections' => SyncRejections::list($db, $id),
            'history' => array_map(
                fn($h) => [
                    'revision' => (int) $h['revision'],
                    'savedAt' => (int) $h['saved_at'],
                    'stats' => self::stats(self::decode($h['profile'])),
                ],
                $db->fetchAllAssociative(
                    'SELECT revision,saved_at,profile FROM town_history WHERE town_id=? ORDER BY revision DESC',
                    [$id],
                ),
            ),
        ];
    }
    /** A light poll for the town page: whether the town saved again and its owner is online. */
    public function townStatus(string $id): array
    {
        $row = $this->database
            ->get()
            ->fetchAssociative(
                'SELECT t.revision,t.saved_at,a.seen_at FROM towns t LEFT JOIN player_activity a ON a.player_id=t.player_id WHERE t.id=?',
                [$id],
            );
        if (!$row) {
            throw new ApiError(404, 'No town has that ID.');
        }
        return [
            'revision' => (int) $row['revision'],
            'savedAt' => (int) $row['saved_at'],
            'ownerSeenAt' => self::time($row['seen_at']),
        ];
    }
    // Same lock order as the owner's saves: the account row, then the live town.
    private function locked(string $id, callable $change): array
    {
        return $this->database->get()->transactional(function ($db) use ($id, $change) {
            $owner = $db->fetchOne('SELECT player_id FROM towns WHERE id=?', [$id]);
            if (!$owner) {
                throw new ApiError(404, 'No town has that ID.');
            }
            $db->fetchOne('SELECT id FROM players WHERE id=? FOR UPDATE', [$owner]);
            $row = $db->fetchAssociative('SELECT * FROM towns WHERE id=? AND deleted_at IS NULL', [
                $id,
            ]);
            if (!$row) {
                throw new ApiError(409, 'This town was deleted.');
            }
            return $change($db, $row);
        });
    }
    // Moderation: rename a town or stop sharing it. Admins never publish a player's town.
    public function updateTown(string $actor, string $id, array $body): array
    {
        SaveService::keys($body, ['name', 'isPublic']);
        if (array_key_exists('isPublic', $body) && $body['isPublic'] !== false) {
            throw new ApiError(422, 'Admins can only stop sharing a town.');
        }
        if (array_key_exists('name', $body) && !is_string($body['name'])) {
            throw new ApiError(422, 'Choose a town name.');
        }
        $this->locked($id, function ($db, $row) use ($actor, $body) {
            $changes = [];
            if (isset($body['name'])) {
                [$name, $normalized] = $this->saves->nameAvailable(
                    $db,
                    $row['player_id'],
                    $row['id'],
                    $body['name'],
                );
                $changes += ['name' => $name, 'normalized_name' => $normalized];
            }
            $name = $changes['name'] ?? $row['name'];
            $listed = $row['listed'] && !array_key_exists('isPublic', $body);
            if ($listed) {
                $this->public->moderate($name);
                $changes['appearance'] = $this->public->projection(
                    json_decode($row['profile']),
                    $name,
                    $row['public_id'],
                );
            } else {
                $changes += ['listed' => 0, 'appearance' => null];
            }
            $db->update('towns', $changes, ['id' => $row['id']]);
            if ($name !== $row['name']) {
                $this->admins->audit(
                    $actor,
                    'town_renamed',
                    $row['id'],
                    $row['name'] . ' → ' . $name,
                );
            }
            if ($row['listed'] && !$listed) {
                $this->admins->audit($actor, 'town_unshared', $row['id'], $name);
            }
            return [];
        });
        return $this->townDetail($id);
    }
    /**
     * One sync event (a rejected or corrected upload) beside the cloud save it was
     * compared with and the state the server replayed from it, all in the replay's
     * comparable form (powers by ID), with its findings.
     */
    public function syncRejection(string $id, string $rejection): array
    {
        $db = $this->database->get();
        $row = SyncRejections::find($db, $id, $rejection);
        $revision = $db->fetchOne('SELECT revision FROM towns WHERE id=? AND deleted_at IS NULL', [
            $id,
        ]);
        $integrity = new SaveIntegrity();
        $comparable = fn(string $json) => ($save = self::decode($json)) instanceof \stdClass
            ? $integrity->comparable($save) ?? $save
            : null;
        return [
            'rejection' => SyncRejections::summary($row),
            // Edits apply only while the town is still at the rejected or corrected revision.
            'current' =>
                $revision !== false && (int) $revision === SyncRejections::resettable($row),
            'cloud' => $comparable($row['cloud']),
            'upload' => $comparable($row['upload']),
            'expected' => $row['expected'] === null ? null : self::decode($row['expected']),
        ];
    }
    /**
     * After comparing a blocked or corrected upload: saves the cloud save it was compared
     * with or the upload, with the admin's edits, as a new revision. The owner's game loads
     * it on its next sync without asking, keeping its own copy as a recovery backup, then
     * syncs from it normally. Restoring a corrected upload undoes a wrong correction.
     */
    public function resetTown(string $actor, string $id, string $rejection, array $body): array
    {
        SaveService::keys($body, ['base', 'changes']);
        if (!in_array($body['base'] ?? null, ['cloud', 'upload'], true)) {
            throw new ApiError(422, 'Start from the cloud save or the upload.');
        }
        $this->locked($id, function ($db, $row) use ($actor, $rejection, $body) {
            $rejected = SyncRejections::find($db, $row['id'], $rejection);
            if (SyncRejections::resettable($rejected) !== (int) $row['revision']) {
                throw new ApiError(
                    409,
                    'This town saved again since this sync event. Compare its latest one.',
                );
            }
            $integrity = SaveService::integrity($row);
            $base = self::decode(
                $body['base'] === 'cloud' ? $rejected['cloud'] : $rejected['upload'],
            );
            $state = $base instanceof \stdClass ? $integrity->comparable($base) : null;
            if ($state === null) {
                throw new ApiError(422, 'This save cannot be read for editing.');
            }
            $this->saveEdited(
                $db,
                $row,
                $integrity,
                SyncRejections::edit($state, $body['changes'] ?? []),
                $actor,
                'town_sync_reset',
                sprintf(
                    'revision %d from the %s, %d value(s) edited',
                    (int) $row['revision'] + 1,
                    $body['base'] === 'cloud' ? 'cloud save' : 'rejected upload',
                    count($body['changes'] ?? []),
                ),
            );
            return [];
        });
        return $this->townDetail($id);
    }
    /** Builder hammers support may hand out, past the cap that limits what play earns. */
    public const MAX_GRANTED_HAMMERS = 99;
    /** The most coins a save holds (JavaScript's largest safe integer). */
    private const MAX_COINS = JsonNumber::MAX_SAFE_INTEGER;
    /**
     * Support's correction after a bug: sets the coins, stored bonuses and builder hammers of
     * the cloud save the admin is looking at. Saved like a reset, so the owner's game loads it
     * on its next sync and keeps its own copy as a recovery backup.
     */
    public function correctTown(string $actor, string $id, array $body): array
    {
        SaveService::keys($body, ['revision', 'coins', 'builderHammers', 'powers']);
        if (!is_int($body['revision'] ?? null)) {
            throw new ApiError(422, 'Send the revision you corrected.');
        }
        if (array_key_exists('powers', $body) && !($body['powers'] instanceof \stdClass)) {
            throw new ApiError(422, 'Send the bonuses by ID.');
        }
        $this->locked($id, function ($db, $row) use ($actor, $body) {
            if ((int) $row['revision'] !== $body['revision']) {
                throw new ApiError(409, 'This town saved again. Reload it and check the values.');
            }
            $integrity = SaveService::integrity($row);
            $save = self::decode($row['profile']);
            $state = $save instanceof \stdClass ? $integrity->comparable($save) : null;
            if ($state === null) {
                throw new ApiError(422, 'This save cannot be read for editing.');
            }
            $edits = [];
            if (array_key_exists('coins', $body)) {
                $edits[] = ['coins', ['town', 'coins'], $body['coins'], self::MAX_COINS];
            }
            if (array_key_exists('builderHammers', $body)) {
                $edits[] = [
                    'builder hammers',
                    ['builderHammers'],
                    $body['builderHammers'],
                    self::MAX_GRANTED_HAMMERS,
                ];
            }
            $capacity = $integrity->bonusCapacity($state);
            foreach ((array) ($body['powers'] ?? []) as $power => $quantity) {
                if (!array_key_exists($power, $state['powers'])) {
                    throw new ApiError(422, 'This game has no bonus called ' . $power . '.');
                }
                $edits[] = [(string) $power, ['powers', $power], $quantity, $capacity];
            }
            $changed = [];
            foreach ($edits as [$label, $path, $value, $maximum]) {
                if (!is_int($value) || $value < 0 || $value > $maximum) {
                    throw new ApiError(
                        422,
                        sprintf('Set %s to a whole number from 0 to %d.', $label, $maximum),
                    );
                }
                $target = &$state;
                foreach ($path as $key) {
                    $target = &$target[$key];
                }
                if ($target !== $value) {
                    $changed[] = sprintf('%s %d → %d', $label, $target, $value);
                    $target = $value;
                }
                unset($target);
            }
            if (!$changed) {
                throw new ApiError(422, 'Change a value first.');
            }
            $this->saveEdited(
                $db,
                $row,
                $integrity,
                $state,
                $actor,
                'town_corrected',
                sprintf('revision %d: %s', (int) $row['revision'] + 1, implode(', ', $changed)),
            );
            return [];
        });
        return $this->townDetail($id);
    }
    /**
     * Saves a state an admin edited (in the replay's comparable form) as the town's next
     * revision. The owner's game loads it on its next sync without asking.
     */
    private function saveEdited(
        Connection $db,
        array $row,
        SaveIntegrity $integrity,
        array $state,
        string $actor,
        string $action,
        string $detail,
    ): void {
        $now = (int) floor(microtime(true) * 1000);
        $latest = json_decode($row['profile'], false, 64, JSON_THROW_ON_ERROR);
        $saved = Honours::load(fn() => $integrity)->keep(
            $integrity->adminReset(
                $state,
                $latest,
                $now,
                $row['id'],
                (int) $row['saved_at'] * 1000,
            ),
            $latest,
            Honours::social($db, 'id', $row['id']),
        );
        $this->storeRevision($db, $row, $saved, $now, SaveService::ADMIN_RESET);
        $this->admins->audit($actor, $action, $row['id'], $detail);
    }
    /**
     * Stores a save an admin made as the town's next revision, the replaced one going to
     * history, under a new upload ID with this prefix. Returns the new revision.
     */
    private function storeRevision(
        Connection $db,
        array $row,
        object $saved,
        int $now,
        string $upload,
        array $changes = [],
    ): int {
        $profile = json_encode($saved, JSON_THROW_ON_ERROR);
        SaveService::archive($db, $row);
        // An admin's save is not a correction the game must announce.
        $changes += ['sync_correction' => null];
        $changes += [
            'profile' => $profile,
            'revision' => (int) $row['revision'] + 1,
            'wins_revision' => (int) $row['revision'] + 1,
            'saved_at' => intdiv($now, 1000),
            'upload_id' => $upload . bin2hex(random_bytes(12)),
            'upload_hash' => hash('sha256', $profile),
        ];
        if ($row['listed']) {
            $changes['appearance'] = $this->public->projection(
                $saved,
                $row['name'],
                $row['public_id'],
            );
        }
        $db->update('towns', $changes, ['id' => $row['id']]);
        return $changes['revision'];
    }
    public function deleteTown(string $actor, string $id, array $body): array
    {
        SaveService::keys($body, ['confirmation']);
        return $this->locked($id, function ($db, $row) use ($actor, $body) {
            if (($body['confirmation'] ?? null) !== $row['name']) {
                throw new ApiError(422, 'Type the town name to confirm deletion.');
            }
            SaveService::tombstone($db, $row['id']);
            $this->admins->audit($actor, 'town_deleted', $row['id'], $row['name']);
            return ['ok' => true];
        });
    }
    // Saved as a new revision, so the replaced save stays in history and the owner's
    // devices pick it up (or ask which copy to keep) exactly as after a save elsewhere.
    public function restoreTown(string $actor, string $id, array $body): array
    {
        SaveService::keys($body, ['revision']);
        if (!is_int($body['revision'] ?? null)) {
            throw new ApiError(422, 'Choose a revision to restore.');
        }
        $this->locked($id, function ($db, $row) use ($actor, $body) {
            $old = $db->fetchAssociative(
                'SELECT revision,profile FROM town_history WHERE town_id=? AND revision=?',
                [$row['id'], $body['revision']],
            );
            if (!$old) {
                throw new ApiError(404, 'That revision is no longer kept.');
            }
            $now = (int) floor(microtime(true) * 1000);
            $latest = json_decode($row['profile'], false, 64, JSON_THROW_ON_ERROR);
            // An older snapshot never revokes the honours earned or verified since.
            $integrity = SaveService::integrity($row);
            $restored = Honours::load(fn() => $integrity)->keep(
                $integrity->restoreKnownCheckpoint(
                    json_decode($old['profile'], false, 64, JSON_THROW_ON_ERROR),
                    $latest,
                    $now,
                    $row['id'],
                    (int) $row['saved_at'] * 1000,
                ),
                $latest,
                Honours::social($db, 'id', $row['id']),
            );
            $revision = $this->storeRevision($db, $row, $restored, $now, 'admin-restore-');
            $this->admins->audit(
                $actor,
                'town_restored',
                $row['id'],
                'revision ' . $old['revision'] . ' saved as revision ' . $revision,
            );
            return [];
        });
        return $this->townDetail($id);
    }

    /** Activity log retention in days: three months unless an admin changes it. */
    public const AUDIT_RETENTION_DAYS = 90;
    /** The retention choices the panel offers, in days. */
    public const AUDIT_RETENTION_CHOICES = [30, 90, 180, 365, 730];
    public static function auditRetention(Connection $db): int
    {
        $days = SiteSettings::get($db, SiteSettings::AUDIT_RETENTION);
        return is_numeric($days) && in_array((int) $days, self::AUDIT_RETENTION_CHOICES, true)
            ? (int) $days
            : self::AUDIT_RETENTION_DAYS;
    }
    /**
     * Removes activity log entries older than the retention (bin/cleanup.php daily, and
     * whenever the log is opened, so it holds without a scheduled task). Returns how many.
     */
    public static function expireAudit(Connection $db, ?int $now = null): int
    {
        return $db->executeStatement('DELETE FROM admin_audit WHERE at<?', [
            ($now ?? time()) - self::auditRetention($db) * 86400,
        ]);
    }
    public function auditLog(array $query): array
    {
        $page = self::page($query);
        $db = $this->database->get();
        self::expireAudit($db);
        $rows = $db->fetchAllAssociative(
            'SELECT * FROM admin_audit ORDER BY id DESC LIMIT 51 OFFSET ' . ($page - 1) * 50,
        );
        return [
            'page' => $page,
            'retentionDays' => self::auditRetention($db),
            'retentionChoices' => self::AUDIT_RETENTION_CHOICES,
            'hasNext' => count($rows) > 50,
            'entries' => array_map(
                fn($r) => [
                    'at' => (int) $r['at'],
                    'admin' => $r['admin'],
                    'action' => $r['action'],
                    'target' => $r['target'],
                    'detail' => $r['detail'],
                ],
                array_slice($rows, 0, 50),
            ),
        ];
    }
    // Changes how long the activity log is kept; shorter applies at once.
    public function setAuditRetention(string $actor, array $body): array
    {
        SaveService::keys($body, ['retentionDays']);
        $days = $body['retentionDays'] ?? null;
        if (!is_int($days) || !in_array($days, self::AUDIT_RETENTION_CHOICES, true)) {
            throw new ApiError(422, 'Choose one of the offered retention periods.');
        }
        return $this->database->get()->transactional(function ($db) use ($actor, $days) {
            $before = self::auditRetention($db);
            SiteSettings::set($db, SiteSettings::AUDIT_RETENTION, (string) $days);
            if ($before !== $days) {
                $this->admins->audit(
                    $actor,
                    'audit_retention_changed',
                    null,
                    "$before → $days days",
                );
            }
            return ['retentionDays' => $days, 'purged' => self::expireAudit($db)];
        });
    }
    public function settings(): array
    {
        return ['privacyContact' => SiteSettings::privacyContact($this->database->get())];
    }
    // The address the privacy notice and the game's account emails give players; an empty
    // value removes it, and the notice then asks players to reply to a game email.
    public function setPrivacyContact(string $actor, array $body): array
    {
        SaveService::keys($body, ['privacyContact']);
        $contact = $body['privacyContact'] ?? null;
        if (!is_string($contact)) {
            throw new ApiError(422, 'Enter an email address, or leave it empty.');
        }
        $contact = trim($contact);
        if ($contact !== '') {
            $contact = Auth::email($contact);
        }
        return $this->database->get()->transactional(function ($db) use ($actor, $contact) {
            $before = SiteSettings::privacyContact($db);
            SiteSettings::set(
                $db,
                SiteSettings::PRIVACY_CONTACT,
                $contact === '' ? null : $contact,
            );
            if ($before !== $contact) {
                $this->admins->audit(
                    $actor,
                    'privacy_contact_changed',
                    null,
                    ($before ?: 'none') . ' → ' . ($contact ?: 'none'),
                );
            }
            return ['privacyContact' => $contact];
        });
    }
    // Purges the activity log now: entries past the retention, or every entry. The purge
    // itself is then recorded, so the log always shows who emptied it and when.
    public function purgeAudit(string $actor, array $body): array
    {
        SaveService::keys($body, ['all']);
        $all = ($body['all'] ?? false) === true;
        return $this->database->get()->transactional(function ($db) use ($actor, $all) {
            $purged = $all
                ? $db->executeStatement('DELETE FROM admin_audit')
                : self::expireAudit($db);
            $this->admins->audit(
                $actor,
                'audit_purged',
                null,
                $all
                    ? "$purged entries, all"
                    : "$purged entries older than " . self::auditRetention($db) . ' days',
            );
            return ['purged' => $purged];
        });
    }
}
