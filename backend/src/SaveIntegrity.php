<?php
declare(strict_types=1);
namespace App;

/**
 * Replays the economy journal when a cloud town has an authoritative checkpoint.
 * Puzzle measurements are claims, not proof that a puzzle was played. Historical
 * saves are accepted once as migration baselines. Money plausibility is observed
 * separately by default; it is an estimate, not an earnings or move allowance.
 */
final class SaveIntegrity
{
    private array $rules;
    private ?string $uploadBuild = null;
    // The town being replayed: a hidden-find receipt is only valid for its own town.
    private string $townId = '';
    // The replayed state a rejected or corrected upload was compared with, for the admin sync log.
    private ?array $expected = null;
    // reconcile() skips a failing action and takes disputed values from the replay.
    private bool $tolerant = false;
    /** @var list<array<string, mixed>> What reconcile() skipped or corrected, oldest first. */
    private array $findings = [];
    // Whether the upload claimed more than the replay in any resource (a review signal).
    private bool $favourable = false;
    // Whether reconcile() saved other protected values than the upload's: the game must
    // load them. Kept apart from the findings, which are capped.
    private bool $changed = false;
    // Receipts journaled before unlimited production carry no `production` stamp and
    // replay with the capped rules their game applied: a forge holding one TNT and a
    // workshop storing ten batches per level. Saves and current receipts use the new rules.
    private bool $cappedProduction = false;
    private const CAPPED_STORAGE_BATCHES = 10;
    /** Counted wins a town remembers, so carryWins() never counts one twice. */
    private const COUNTED_WINS = 64;
    // Set while a save is sealed whose list starts again: wins of older copies stay out of it.
    private ?int $winGeneration = null;
    private int $revision = 0;
    private bool $winsForeign = false;
    // A carried win's chests were rolled in another town: this one may have no room for them.
    private bool $carrying = false;
    /** Findings kept per upload; the first ones explain a desync, the rest repeat it. */
    public const MAX_FINDINGS = 40;
    /** Protected save fields compared whole, at the top of the save and in its town. */
    private const PROTECTED_TOP = [
        'records',
        'continuousRecords',
        'builderHammers',
        'chestsWithoutBuilderHammer',
        'issuedRun',
        'settledRun',
        'shopVisit',
        'vipReceipts',
    ];
    private const PROTECTED_TOWN = [
        'coins',
        'moonstoneVersion',
        'moonstones',
        'moonstonesEarned',
        'moonstoneProduction',
        'era',
        'buildings',
        'buildingEras',
        'buildingEraLevels',
        'projects',
        'completedRuns',
        'forge',
        'saloonVisitAt',
        'income',
        'lastCollections',
        'events',
        'nextRaidRun',
    ];
    // Record fields the replay owns; any other field a record holds is the client's.
    private const RECORD_FIELDS = ['score', 'stars', 'bestTimeMs'];
    private const CONTINUOUS_FIELDS = ['score', 'coins', 'moonstoneGems'];
    private const CLOCK_SKEW_MS = 300000;
    // The exported catalog is large: decode it once per request, not once per instance.
    private static ?array $catalog = null;
    public function __construct(?array $rules = null)
    {
        $this->rules = $rules ?? self::catalog();
    }
    private static function catalog(): array
    {
        $path = dirname(__DIR__) . '/content/save-rules.json';
        return self::$catalog ??= is_file($path)
            ? json_decode(file_get_contents($path), true, 64, JSON_THROW_ON_ERROR)
            : [];
    }
    /**
     * The save formats the game reads, SUPPORTED_SAVE_SCHEMAS in src/data/saveFormat.js.
     * @return list<int>
     */
    public static function supportedSchemaVersions(): array
    {
        $versions = self::catalog()['supportedSchemaVersions'] ?? null;
        if (
            !is_array($versions) ||
            !$versions ||
            !array_is_list($versions) ||
            array_filter($versions, fn($version) => !self::integer($version, 1))
        ) {
            self::incompatible();
        }
        return $versions;
    }
    private static function invalid(string $field): never
    {
        throw new ApiError(
            422,
            'This save contains incompatible progress. Your local copy and the last cloud save are safe.',
            ['code' => 'save_integrity_invalid', 'field' => $field],
        );
    }
    private static function incompatible(): never
    {
        throw new ApiError(
            422,
            'This town needs compatible game rules before it can sync. Your local copy and the last cloud save are safe.',
            ['code' => 'save_rules_unsupported'],
        );
    }
    /**
     * The replay disagrees with the upload. `$check` names the failed condition and the
     * two values show what the server had and what the upload asked for, so an admin
     * reads the cause instead of comparing whole saves.
     */
    private static function mismatch(
        string $field,
        ?string $check = null,
        mixed $server = null,
        mixed $client = null,
    ): never {
        throw new ApiError(
            422,
            'This progress could not be reconciled with its cloud checkpoint. Your local copy and the last cloud save are safe.',
            array_filter(
                [
                    'code' => 'save_integrity_mismatch',
                    'field' => $field,
                    'check' => $check,
                    'server' => $server,
                    'client' => $client,
                ],
                fn($value) => $value !== null,
            ),
        );
    }
    private function ready(): void
    {
        foreach (
            [
                'eraOrder',
                'eras',
                'buildings',
                'powers',
                'rewards',
                'shop',
                'levels',
                'chapters',
                'economy',
                'defaultProfile',
            ]
            as $key
        ) {
            if (!isset($this->rules[$key])) {
                self::incompatible();
            }
        }
        if (
            ($this->rules['version'] ?? null) !== 1 ||
            !self::integer($this->rules['eraBuildingLevels'] ?? null, 1) ||
            !self::integer($this->rules['maxConstructionRuns'] ?? null, 1) ||
            !is_string($this->rules['eraOrder'][0] ?? null)
        ) {
            self::incompatible();
        }
        $this->incidentId();
        $income = $this->rules['economy']['saloonIncome'] ?? null;
        $raid = $this->rules['economy']['raid'] ?? null;
        if (
            !is_array($income) ||
            !JsonNumber::finite($income['rate'] ?? null) ||
            !JsonNumber::finite($income['happinessPercent'] ?? null) ||
            !JsonNumber::finite($income['dinerBonus'] ?? null) ||
            !is_array($raid) ||
            !is_array($raid['gangSizes'] ?? null) ||
            !self::integer($raid['smallestGang'] ?? null, 1) ||
            !self::integer($raid['lossPerRider'] ?? null) ||
            !self::integer($raid['lossCap'] ?? null) ||
            !self::integer($raid['coinShare'] ?? null, 1) ||
            !self::integer($raid['keepCoins'] ?? null)
        ) {
            self::incompatible();
        }
        foreach ($raid['gangSizes'] as $step) {
            if (
                !self::integer($step['development'] ?? null) ||
                !self::integer($step['riders'] ?? null, 1)
            ) {
                self::incompatible();
            }
        }
        $vipSpend = $this->rules['economy']['vipSpend'] ?? null;
        if (
            !is_array($vipSpend) ||
            !self::integer($vipSpend['version'] ?? null, 1) ||
            !is_array($vipSpend['bases'] ?? null) ||
            !isset(
                $vipSpend['bases'][0],
                $vipSpend['bases'][1],
                $vipSpend['bases'][$vipSpend['version']],
            ) ||
            ($vipSpend['depthRule'] ?? null) !== 'highest-completed-normal-level'
        ) {
            self::incompatible();
        }
        foreach ($vipSpend['bases'] as $version => $base) {
            if (!self::integer($version, 0) || !self::integer($base, 1)) {
                self::incompatible();
            }
        }
        $moonstones = $this->rules['economy']['moonstones'] ?? null;
        if (
            !is_array($moonstones) ||
            ($moonstones['version'] ?? null) !== 2 ||
            !self::integer($moonstones['continuousGemsPerPuzzle'] ?? null, 1) ||
            !self::integer($moonstones['continuousPuzzlesPerLevel'] ?? null, 1) ||
            !self::integer($moonstones['runs'] ?? null, 1) ||
            !self::integer($moonstones['saleCoins'] ?? null, 1) ||
            !is_array($moonstones['buildings'] ?? null) ||
            !self::integer($this->rules['buildings']['moonstoneWorkshop']['maxLevel'] ?? null, 1)
        ) {
            self::incompatible();
        }
        foreach ($moonstones['buildings'] as $id) {
            if (!is_string($id) || !isset($this->rules['buildings'][$id])) {
                self::incompatible();
            }
        }
        foreach ($this->rules['eraOrder'] as $id) {
            if (!is_string($id) || !is_array($this->rules['eras'][$id] ?? null)) {
                self::incompatible();
            }
            $era = $this->rules['eras'][$id];
            foreach (
                [
                    'enabled',
                    'style',
                    'incident',
                    'incidentGate',
                    'waterworks',
                    'farmCapacity',
                    'buildingOffers',
                ]
                as $key
            ) {
                if (!array_key_exists($key, $era)) {
                    self::incompatible();
                }
            }
            if (
                !is_bool($era['enabled']) ||
                !is_array($era['waterworks']) ||
                !is_array($era['farmCapacity']) ||
                !is_array($era['buildingOffers']) ||
                ($era['incidentGate'] !== null &&
                    (!is_array($era['incidentGate']) ||
                        array_filter($era['incidentGate'], fn($id) => !is_string($id))))
            ) {
                self::incompatible();
            }
        }
        foreach ($this->rules['levels'] as $level) {
            if (!is_array($level)) {
                self::incompatible();
            }
            if (!array_key_exists('compatibleTargets', $level)) {
                continue;
            }
            if (!is_array($level['compatibleTargets'])) {
                self::incompatible();
            }
            foreach ($level['compatibleTargets'] as $targets) {
                if (!is_array($targets)) {
                    self::incompatible();
                }
                foreach (['chestTarget', 'starScoreTarget', 'speedTargetMs'] as $field) {
                    if (!JsonNumber::finite($targets[$field] ?? null)) {
                        self::incompatible();
                    }
                }
            }
        }
    }
    private static function integer(
        mixed $value,
        int $min = 0,
        int $max = JsonNumber::MAX_SAFE_INTEGER,
    ): bool {
        return is_int($value) && $value >= $min && $value <= $max;
    }
    private static function associative(mixed $value): bool
    {
        return is_array($value) && ($value === [] || !array_is_list($value));
    }
    private static function arrayOf(object $value): array
    {
        return json_decode(json_encode($value, JSON_THROW_ON_ERROR), true, 64, JSON_THROW_ON_ERROR);
    }
    private static function canonical(mixed $value): mixed
    {
        if (!is_array($value)) {
            return $value;
        }
        if (!array_is_list($value)) {
            ksort($value);
        }
        foreach ($value as &$entry) {
            $entry = self::canonical($entry);
        }
        return $value;
    }
    private static function same(mixed $a, mixed $b): bool
    {
        return json_encode(self::canonical($a), JSON_THROW_ON_ERROR) ===
            json_encode(self::canonical($b), JSON_THROW_ON_ERROR);
    }
    private static function difference(mixed $expected, mixed $actual, string $path): string
    {
        if (is_array($expected) && is_array($actual)) {
            foreach (array_unique([...array_keys($expected), ...array_keys($actual)]) as $key) {
                if (!array_key_exists($key, $expected) || !array_key_exists($key, $actual)) {
                    return $path . '.' . $key;
                }
                if (!self::same($expected[$key], $actual[$key])) {
                    return self::difference($expected[$key], $actual[$key], $path . '.' . $key);
                }
            }
        }
        return $path;
    }
    /** Validate catalog IDs and actual storage/progression ranges, including old tiers. */
    public function validate(object $profile): void
    {
        $this->ready();
        $p = self::arrayOf($profile);
        $town = $p['town'] ?? null;
        if (
            !is_array($town) ||
            !self::associative($town['buildings'] ?? null) ||
            !is_string($town['era'] ?? null) ||
            !is_array($p['powers'] ?? null) ||
            !self::associative($p['records'] ?? null) ||
            !self::associative($p['continuousRecords'] ?? null)
        ) {
            self::invalid('profile');
        }
        if (!self::integer($town['coins'] ?? null)) {
            self::invalid('town.coins');
        }
        if (
            ($p['schemaVersion'] ?? 2) >= 3 ||
            array_intersect(
                ['moonstoneVersion', 'moonstones', 'moonstonesEarned', 'moonstoneProduction'],
                array_keys($town),
            )
        ) {
            $production = $town['moonstoneProduction'] ?? null;
            if (
                !in_array($town['moonstoneVersion'] ?? null, [1, 2], true) ||
                (($p['schemaVersion'] ?? 2) >= 4 && $town['moonstoneVersion'] !== 2) ||
                ($town['moonstoneVersion'] === 2 && ($p['schemaVersion'] ?? 2) < 4) ||
                !self::integer($town['moonstones'] ?? null) ||
                !self::integer($town['moonstonesEarned'] ?? null) ||
                $town['moonstones'] > $town['moonstonesEarned'] ||
                !is_array($production) ||
                !self::integer(
                    $production['progress'] ?? null,
                    0,
                    $this->rules['economy']['moonstones']['runs'] - 1,
                ) ||
                !self::integer(
                    $town['buildings']['moonstoneWorkshop'] ?? 0,
                    0,
                    $this->rules['buildings']['moonstoneWorkshop']['maxLevel'],
                ) ||
                ($town['moonstoneVersion'] === 1
                    ? !self::integer(
                            $production['charge'] ?? null,
                            0,
                            $town['buildings']['moonstoneWorkshop'] ?? 0,
                        ) ||
                        ($production['charge'] && $production['progress'])
                    : !self::integer($production['stored'] ?? null))
            ) {
                self::invalid('town.moonstones');
            }
            $buildingCredit = $this->moonBuildingCredit($town);
            $continuousCredit = 0;
            foreach ($p['continuousRecords'] as $record) {
                $gems = $record['moonstoneGems'] ?? 0;
                if (self::integer($gems)) {
                    $continuousCredit += (int) floor(
                        $gems / $this->rules['economy']['moonstones']['continuousGemsPerPuzzle'],
                    );
                }
            }
            // Enrollment remains an unverified historical baseline, like coins.
            // Even there a balance must fit claimed normal and continuous production history.
            if (
                !self::integer($town['completedRuns'] ?? 0) ||
                $town['moonstonesEarned'] >
                    $buildingCredit +
                        min(
                            JsonNumber::MAX_SAFE_INTEGER,
                            (($town['completedRuns'] ?? 0) + $continuousCredit) *
                                $this->rules['buildings']['moonstoneWorkshop']['maxLevel'],
                        )
            ) {
                self::invalid('town.moonstonesEarned');
            }
        }
        if (
            !isset($this->rules['eras'][$town['era']]) ||
            !$this->rules['eras'][$town['era']]['enabled']
        ) {
            self::incompatible();
        }
        foreach ($town['buildings'] as $id => $level) {
            $definition = $this->rules['buildings'][$id] ?? null;
            if (!$definition) {
                self::incompatible();
            }
            $maximum = $this->keepsLegacyLevels($id, $town['progressionVersion'] ?? null)
                ? $definition['legacyMaxLevel']
                : $definition['maxLevel'];
            if (!self::integer($level, 0, $maximum)) {
                self::invalid('town.buildings.' . $id);
            }
        }
        foreach (['buildingEras', 'buildingEraLevels', 'projects'] as $key) {
            if (array_key_exists($key, $town) && !self::associative($town[$key])) {
                self::invalid('town.' . $key);
            }
        }
        foreach ($town['buildingEras'] ?? [] as $id => $era) {
            if (!is_string($era)) {
                self::invalid('town.buildingEras.' . $id);
            }
            if (!isset($this->rules['buildings'][$id], $this->rules['eras'][$era])) {
                self::incompatible();
            }
            if ($this->eraIndex($era) > $this->eraIndex($town['era'])) {
                self::invalid('town.buildingEras.' . $id);
            }
        }
        foreach ($town['buildingEraLevels'] ?? [] as $id => $level) {
            if (!isset($this->rules['buildings'][$id])) {
                self::incompatible();
            }
            if (!self::integer($level, 0, $this->rules['eraBuildingLevels'])) {
                self::invalid('town.buildingEraLevels.' . $id);
            }
        }
        $powerIds = [];
        foreach ($p['powers'] as $power) {
            if (
                !is_array($power) ||
                !is_string($power['id'] ?? null) ||
                !self::integer($power['quantity'] ?? null)
            ) {
                self::invalid('powers');
            }
            $id = $power['id'] === 'hammer' ? 'tnt' : $power['id'];
            if (!in_array($id, $this->rules['powers'], true)) {
                self::incompatible();
            }
            if (isset($powerIds[$id])) {
                self::invalid('powers');
            }
            $powerIds[$id] = true;
        }
        foreach (
            ['builderHammers', 'issuedRun', 'settledRun', 'shopVisit', 'chestsWithoutBuilderHammer']
            as $key
        ) {
            if (array_key_exists($key, $p) && !self::integer($p[$key])) {
                self::invalid($key);
            }
        }
        if (($p['settledRun'] ?? 0) > ($p['issuedRun'] ?? 0)) {
            self::invalid('settledRun');
        }
        foreach (['completedRuns', 'saloonVisitAt', ...$this->hiddenFindFields()] as $key) {
            if (array_key_exists($key, $town) && !self::integer($town[$key])) {
                self::invalid('town.' . $key);
            }
        }
        foreach (['records', 'continuousRecords'] as $key) {
            foreach ($p[$key] as $id => $record) {
                if (!isset($this->rules['levels'][$id])) {
                    self::incompatible();
                }
                if (!is_array($record)) {
                    self::invalid($key . '.' . $id);
                }
                if (isset($record['score']) && !JsonNumber::finite($record['score'])) {
                    self::invalid($key . '.' . $id . '.score');
                }
                if ($key === 'records' && !self::integer($record['stars'] ?? null, 1, 3)) {
                    self::invalid('records.' . $id . '.stars');
                }
                if (
                    isset($record['bestTimeMs']) &&
                    !JsonNumber::finite($record['bestTimeMs'], 0.000001)
                ) {
                    self::invalid('records.' . $id . '.bestTimeMs');
                }
                if (
                    $key === 'continuousRecords' &&
                    !self::integer(
                        $record['coins'] ?? null,
                        0,
                        $this->rules['rewards']['continuousCoinCap'],
                    )
                ) {
                    self::invalid('continuousRecords.' . $id . '.coins');
                }
                if (
                    $key === 'continuousRecords' &&
                    isset($record['moonstoneGems']) &&
                    !self::integer(
                        $record['moonstoneGems'],
                        0,
                        $this->rules['economy']['moonstones']['continuousGemsPerPuzzle'] *
                            $this->rules['economy']['moonstones']['continuousPuzzlesPerLevel'],
                    )
                ) {
                    self::invalid('continuousRecords.' . $id . '.moonstoneGems');
                }
            }
        }
        foreach ($town['projects'] ?? [] as $id => $project) {
            if (!isset($this->rules['buildings'][$id])) {
                self::incompatible();
            }
            if (
                !is_array($project) ||
                ($project['id'] ?? null) !== $id ||
                !self::integer($project['stage'] ?? null, 1) ||
                !self::integer($project['required'] ?? null, 1, 5) ||
                !self::integer($project['wins'] ?? null, 0, $project['required'])
            ) {
                self::invalid('town.projects.' . $id);
            }
            if (($project['type'] ?? null) === 'modernization') {
                foreach (['fromEra', 'targetEra'] as $key) {
                    if (!is_string($project[$key] ?? null)) {
                        self::invalid('town.projects.' . $id . '.' . $key);
                    }
                    if (!isset($this->rules['eras'][$project[$key]])) {
                        self::incompatible();
                    }
                }
            } elseif (
                $project['stage'] !== ($town['buildings'][$id] ?? 0) + 1 ||
                $project['stage'] > $this->rules['buildings'][$id]['legacyMaxLevel']
            ) {
                self::invalid('town.projects.' . $id . '.stage');
            }
        }
        if (array_key_exists('pendingChests', $p) && !is_array($p['pendingChests'])) {
            self::invalid('pendingChests');
        }
        $sources = [];
        foreach ($p['pendingChests'] ?? [] as $chest) {
            if (
                !is_array($chest) ||
                !is_string($chest['id'] ?? null) ||
                !self::integer($chest['runId'] ?? null, 1) ||
                $chest['runId'] !== ($p['settledRun'] ?? 0) ||
                !in_array($chest['source'] ?? null, ['completion', 'score', 'speed'], true) ||
                !self::integer($chest['levelId'] ?? null, 1) ||
                !isset($this->rules['levels'][$chest['levelId']]) ||
                !$this->knownChestTerms($chest) ||
                !is_array($chest['items'] ?? null) ||
                count($chest['items']) !== 1 ||
                !is_array($chest['items'][0] ?? null) ||
                !is_string($chest['items'][0]['id'] ?? null) ||
                !$this->chestReward($chest['items'][0]['id'], $chest)
            ) {
                self::invalid('pendingChests');
            }
            $key = $chest['runId'] . '-' . $chest['source'];
            if (isset($sources[$key])) {
                self::invalid('pendingChests');
            }
            $sources[$key] = true;
        }
        if (array_key_exists('income', $town)) {
            if (!is_array($town['income'])) {
                self::invalid('town.income');
            }
            foreach (['stored', 'remainder'] as $key) {
                if (!self::integer($town['income'][$key] ?? null)) {
                    self::invalid('town.income.' . $key);
                }
            }
            if (($town['income']['at'] ?? null) !== null && !self::integer($town['income']['at'])) {
                self::invalid('town.income.at');
            }
            if ($town['income']['remainder'] >= $this->rules['economy']['hourMs']) {
                self::invalid('town.income.remainder');
            }
        }
        if (
            array_key_exists('forge', $town) &&
            (!is_array($town['forge']) ||
                !self::integer($town['forge']['progress'] ?? null, 0, 19) ||
                !self::integer($town['forge']['charge'] ?? null))
        ) {
            self::invalid('town.forge');
        }
        if (array_key_exists('events', $town) && !self::associative($town['events'])) {
            self::invalid('town.events');
        }
        foreach ($town['events'] ?? [] as $event) {
            if (
                !is_array($event) ||
                !self::integer($event['id'] ?? null, 1) ||
                !self::integer($event['loss'] ?? null) ||
                !self::integer($event['gangSize'] ?? null, 1) ||
                !self::integer($event['sheriffLevel'] ?? null) ||
                !is_bool($event['seen'] ?? null)
            ) {
                self::invalid('town.events');
            }
        }
        if (array_key_exists('shopStock', $p)) {
            if (!is_array($p['shopStock'])) {
                self::invalid('shopStock');
            }
            $ids = [];
            foreach ($p['shopStock'] as $offer) {
                if (
                    !is_array($offer) ||
                    !is_string($offer['id'] ?? null) ||
                    !in_array($offer['id'], $this->rules['powers'], true) ||
                    !is_bool($offer['sold'] ?? null) ||
                    isset($ids[$offer['id']])
                ) {
                    self::invalid('shopStock');
                }
                $ids[$offer['id']] = true;
            }
        }
        if (
            array_key_exists('vipReceipts', $p) &&
            (!is_array($p['vipReceipts']) ||
                array_filter($p['vipReceipts'], fn($key) => !is_string($key) || strlen($key) > 160))
        ) {
            self::invalid('vipReceipts');
        }
        if (array_key_exists('lastCollections', $town)) {
            if (!self::associative($town['lastCollections'])) {
                self::invalid('town.lastCollections');
            }
            foreach ($town['lastCollections'] as $id => $at) {
                if (
                    !array_key_exists(
                        $id,
                        $this->rules['defaultProfile']['town']['lastCollections'],
                    )
                ) {
                    self::incompatible();
                }
                if ($at !== null && !self::integer($at)) {
                    self::invalid('town.lastCollections.' . $id);
                }
            }
        }
        if (
            array_key_exists('nextRaidRun', $town) &&
            $town['nextRaidRun'] !== null &&
            !self::integer($town['nextRaidRun'])
        ) {
            self::invalid('town.nextRaidRun');
        }
    }
    /** The saved town event every era's incident uses, BANDIT_EVENT in src/data/town.js. */
    private function incidentId(): string
    {
        $id = $this->rules['economy']['banditEvent'] ?? null;
        if (!is_string($id) || $id === '') {
            self::incompatible();
        }
        return $id;
    }
    private function eraIndex(string $id): int
    {
        $index = array_search($id, $this->rules['eraOrder'], true);
        return $index === false ? -1 : $index;
    }
    private function normalized(array $profile): array
    {
        $defaults = $this->rules['defaultProfile'];
        $p = array_replace($defaults, $profile);
        $p['town'] = array_replace($defaults['town'], $profile['town']);
        foreach (['buildings', 'buildingEras', 'buildingEraLevels', 'lastCollections'] as $key) {
            $p['town'][$key] = array_replace($defaults['town'][$key], $profile['town'][$key] ?? []);
        }
        foreach ($this->rules['buildings'] as $id => $building) {
            $p['town']['buildings'][$id] = min(
                $building['maxLevel'],
                $p['town']['buildings'][$id] ?? 0,
            );
        }
        // Mirrors normalizeTown(): buildings shortened after the save's progression version
        // move down to their final stage, and a paid redundant tier is refunded once.
        $version = $profile['town']['progressionVersion'] ?? null;
        foreach ($p['town']['projects'] as $id => $project) {
            $building = $this->rules['buildings'][$id];
            if (!$this->keepsLegacyLevels($id, $version)) {
                continue;
            }
            if (($project['type'] ?? null) === 'modernization') {
                // A modernization starts from the finished building, so it moves with it.
                $p['town']['projects'][$id]['stage'] =
                    $project['stage'] -
                    max(0, ($profile['town']['buildings'][$id] ?? 0) - $building['maxLevel']);
            } elseif (
                $project['stage'] > $building['maxLevel'] &&
                $project['stage'] <= $building['legacyMaxLevel'] &&
                $project['stage'] === ($profile['town']['buildings'][$id] ?? 0) + 1 &&
                $project['required'] === 1 &&
                self::integer($project['wins'], 0, 1)
            ) {
                $p['town']['coins'] = (int) min(
                    JsonNumber::MAX_SAFE_INTEGER,
                    $p['town']['coins'] +
                        ($building['legacyUpgradeCosts'][$project['stage'] - 1] ?? 0),
                );
                unset($p['town']['projects'][$id]);
            }
        }
        // Mirrors normalizeTown(): an older project never waits for more puzzles than the
        // offer it belongs to, and its wins are clamped with it.
        foreach ($p['town']['projects'] as $id => $project) {
            $runs = $this->projectRuns($p['town'], $id, $project);
            if ($runs !== null) {
                $p['town']['projects'][$id]['required'] = min($project['required'], $runs);
                $p['town']['projects'][$id]['wins'] = min($project['wins'], $runs);
            }
        }
        $p['town']['progressionVersion'] = $defaults['town']['progressionVersion'];
        if (!in_array($profile['town']['moonstoneVersion'] ?? null, [1, 2], true)) {
            $credit = $this->moonBuildingCredit($p['town']);
            $p['town']['moonstoneVersion'] = 1;
            $p['town']['moonstones'] = $credit;
            $p['town']['moonstonesEarned'] = $credit;
            $p['town']['moonstoneProduction'] = ['progress' => 0, 'charge' => 0];
        }

        $powers = array_fill_keys($this->rules['powers'], 0);
        foreach ($profile['powers'] ?? [] as $power) {
            $powers[$power['id'] === 'hammer' ? 'tnt' : $power['id']] = $power['quantity'];
        }
        // The hammer cap limits what play earns, not what a save holds: support can grant more.
        $overflow = 0;
        $capacity = $this->powerCapacity($p['town']);
        foreach ($powers as &$quantity) {
            $overflow += max(0, $quantity - $capacity);
            $quantity = min($quantity, $capacity);
        }
        unset($quantity);
        $p['town']['coins'] = (int) min(
            JsonNumber::MAX_SAFE_INTEGER,
            $p['town']['coins'] + $overflow * $this->rules['rewards']['overflowCoins'],
        );
        $p['powers'] = $powers;
        $p['chestsWithoutBuilderHammer'] = min(9, $p['chestsWithoutBuilderHammer']);
        $this->settleForge($p['town']);
        return $p;
    }
    /**
     * The puzzles a project's offer asks, as projectRuns() and the modernization offer give
     * them to normalizeTown(); null when the game has no offer to clamp the project to.
     */
    private function projectRuns(array $town, string $id, array $project): ?int
    {
        if (($project['type'] ?? null) === 'modernization') {
            unset($town['projects'][$id]);
            $offer = $this->offer($town, $id);
            return ($offer['type'] ?? null) === 'modernization' &&
                $offer['stage'] === $project['stage'] &&
                $offer['targetEra'] === $project['targetEra'] &&
                $offer['runs'] > 0
                ? $offer['runs']
                : null;
        }
        $runs = $this->rules['buildings'][$id]['upgrades'][$project['stage'] - 1]['runs'] ?? 1;
        return $runs > 0 ? min($this->rules['maxConstructionRuns'], $runs) : null;
    }
    private function protected(array $p): array
    {
        $result = [];
        foreach (self::PROTECTED_TOP as $key) {
            $result[$key] = $p[$key];
        }
        $result['powers'] = $p['powers'];
        foreach ($result['records'] as &$record) {
            $record = array_intersect_key($record, array_flip(self::RECORD_FIELDS));
        }
        foreach ($result['continuousRecords'] as &$record) {
            $record = array_intersect_key($record, array_flip(self::CONTINUOUS_FIELDS));
        }
        unset($record);
        foreach ($result['continuousRecords'] as &$record) {
            $record['moonstoneGems'] ??= 0;
        }
        unset($record);
        $result['shopStock'] = array_map(
            fn($offer) => ['id' => $offer['id'], 'sold' => $offer['sold'] === true],
            $p['shopStock'],
        );
        $result['pendingChests'] = array_map(
            fn($chest) => [
                'id' => $chest['id'],
                'runId' => $chest['runId'],
                'source' => $chest['source'],
                'levelId' => $chest['levelId'],
                'economyVersion' => $chest['economyVersion'] ?? 1,
                'era' => ($chest['economyVersion'] ?? 1) >= 3 ? $chest['era'] ?? null : null,
                'rewardId' => $chest['items'][0]['id'],
            ],
            $p['pendingChests'],
        );
        foreach ($this->protectedTown() as $key) {
            $result['town'][$key] = $p['town'][$key];
        }
        $result['town']['landmarks'] = [
            'areas' => $p['town']['personalisation']['areas'] ?? [],
            'levels' => $p['town']['personalisation']['areaLevels'] ?? [],
        ];
        return $result;
    }
    private function journal(mixed $value): ?array
    {
        if ($value === null) {
            return null;
        }
        if (
            is_array($value) &&
            self::integer($value['version'] ?? null, 1) &&
            $value['version'] !== 1
        ) {
            throw new ApiError(
                422,
                'This journal needs a compatible game version before it can sync. Your local copy and the last cloud save are safe.',
                ['code' => 'save_integrity_unsupported'],
            );
        }
        if (
            !is_array($value) ||
            ($value['version'] ?? null) !== 1 ||
            !is_string($value['epoch'] ?? null) ||
            !preg_match(
                '/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/D',
                $value['epoch'],
            ) ||
            !self::integer($value['baseSequence'] ?? null) ||
            !is_array($value['actions'] ?? null)
        ) {
            self::invalid('integrity');
        }
        $sequence = $value['baseSequence'];
        $ids = [];
        foreach ($value['actions'] as $action) {
            if (
                !is_array($action) ||
                !self::integer($action['sequence'] ?? null, 1) ||
                $action['sequence'] !== $sequence + 1 ||
                !is_string($action['id'] ?? null) ||
                !preg_match(
                    '/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/D',
                    $action['id'],
                ) ||
                isset($ids[$action['id']]) ||
                !is_string($action['kind'] ?? null) ||
                !is_array($action['data'] ?? null)
            ) {
                self::invalid('integrity.actions');
            }
            $sequence = $action['sequence'];
            $ids[$action['id']] = true;
        }
        return $value;
    }
    /**
     * The game build that queued an upload ("1.2.1+3f2a9c1b0d4e": its version and the
     * start of its save-rules digest), or null for an older game that did not say. At
     * most 64 characters, the width of its sync event column.
     */
    public static function clientBuild(mixed $profile): ?string
    {
        $build = $profile instanceof \stdClass ? $profile->integrity->clientBuild ?? null : null;
        return self::validBuild($build);
    }
    private static function validBuild(mixed $build): ?string
    {
        return is_string($build) && preg_match('/^[0-9A-Za-z._-]{1,32}\+[a-f0-9]{8,31}$/D', $build)
            ? $build
            : null;
    }
    /** Whether a client build replays with this server's save rules; null when unknown. */
    public static function sameRules(?string $build, ?string $digest = null): ?bool
    {
        $digest ??= self::catalog()['contentDigest'] ?? null;
        if ($build === null || !is_string($digest)) {
            return null;
        }
        return str_starts_with($digest, explode('+', $build)[1]);
    }
    public static function receipt(object $profile): ?array
    {
        $journal = $profile->integrity ?? null;
        if (!($journal instanceof \stdClass) || ($journal->version ?? null) !== 1) {
            return null;
        }
        $receipt = [
            'version' => 1,
            'epoch' => $journal->epoch,
            'ackSequence' => $journal->baseSequence,
            'status' => $journal->status ?? 'tracked',
        ];
        if (is_string($journal->checkpoint ?? null)) {
            $receipt['checkpoint'] = $journal->checkpoint;
        }
        $check = $journal->context->moneyBudget->lastCheck ?? null;
        if ($check instanceof \stdClass) {
            $receipt['moneyBudget'] = get_object_vars($check);
        }
        return $receipt;
    }
    private function signedCheckpoint(
        array $state,
        array $context,
        string $epoch,
        int $sequence,
        string $townId,
    ): string {
        $state = array_intersect_key(
            $state,
            array_flip([
                'records',
                'continuousRecords',
                'powers',
                'builderHammers',
                'chestsWithoutBuilderHammer',
                'issuedRun',
                'settledRun',
                'shopVisit',
                'shopStock',
                'pendingChests',
                'vipReceipts',
                'town',
            ]),
        );
        $town = $state['town'];
        $state['town'] = array_intersect_key(
            $town,
            array_flip([
                'coins',
                'moonstoneVersion',
                'moonstones',
                'moonstonesEarned',
                'moonstoneProduction',
                'era',
                'buildings',
                'buildingEras',
                'buildingEraLevels',
                'projects',
                'completedRuns',
                'forge',
                'saloonVisitAt',
                ...$this->hiddenFindFields(),
                'income',
                'lastCollections',
                'events',
                'nextRaidRun',
                'transition',
            ]),
        );
        // The landmarks the replay protects (protected(): town.landmarks), so a restore of
        // this checkpoint compares monuments and commissions with what was signed. Older
        // checkpoints lack the key; landmarks() recovers theirs from the cloud history.
        $state['town']['personalisation'] = [
            'areas' => $town['personalisation']['areas'] ?? [],
            'areaLevels' => $town['personalisation']['areaLevels'] ?? [],
        ];
        $payload = json_encode(
            [
                'version' => 1,
                'townId' => $townId,
                'epoch' => $epoch,
                'sequence' => $sequence,
                'state' => $state,
                'context' => $context,
            ],
            JSON_THROW_ON_ERROR,
        );
        if (strlen($payload) > 1048576) {
            throw new ApiError(
                413,
                'A town checkpoint must be smaller than 1 MB. Your local copy is safe.',
            );
        }
        $body = rtrim(strtr(base64_encode(gzcompress($payload, 6)), '+/', '-_'), '=');
        return $body .
            '.' .
            hash_hmac('sha256', 'prospect-hollow:save-checkpoint:v1:' . $body, Env::appSecret());
    }
    /**
     * A signed checkpoint's state with its protected landmarks. A checkpoint signed before
     * they were carried takes them from the cloud save sealed with that same checkpoint,
     * which recorded the same town. A restore can seal another save at the same epoch and
     * sequence, so that pair alone decides only for a save stored without its checkpoint.
     * Without either, the checkpoint vouches for no landmarks, as before.
     *
     * @param array<string, mixed> $signed From readCheckpoint().
     * @param string $token The checkpoint as the client sent it.
     * @param list<object|null> $saves The current cloud save and its history.
     * @return array<string, mixed>
     */
    private function landmarks(array $signed, string $token, array $saves): array
    {
        $state = $signed['state'];
        if (is_array($state['town']['personalisation'] ?? null)) {
            return $state;
        }
        $sealed = null;
        foreach ($saves as $save) {
            $data = $save ? self::arrayOf($save) : null;
            $integrity = $data['integrity'] ?? null;
            if (
                ($integrity['epoch'] ?? null) !== $signed['epoch'] ||
                ($integrity['baseSequence'] ?? null) !== $signed['sequence']
            ) {
                continue;
            }
            if (($integrity['checkpoint'] ?? null) === $token) {
                $sealed = $data;
                break;
            }
            if (!isset($integrity['checkpoint'])) {
                $sealed ??= $data;
            }
        }
        if ($sealed) {
            $state['town']['personalisation'] = [
                'areas' => $sealed['town']['personalisation']['areas'] ?? [],
                'areaLevels' => $sealed['town']['personalisation']['areaLevels'] ?? [],
            ];
        }
        return $state;
    }
    private function readCheckpoint(mixed $token, string $townId): ?array
    {
        if (!is_string($token) || strlen($token) > 1048576) {
            return null;
        }
        $parts = explode('.', $token);
        if (
            count($parts) !== 2 ||
            !preg_match('/^[a-zA-Z0-9_-]+$/D', $parts[0]) ||
            !preg_match('/^[a-f0-9]{64}$/D', $parts[1])
        ) {
            return null;
        }
        if (
            !hash_equals(
                hash_hmac(
                    'sha256',
                    'prospect-hollow:save-checkpoint:v1:' . $parts[0],
                    Env::appSecret(),
                ),
                $parts[1],
            )
        ) {
            return null;
        }
        $compressed = base64_decode(strtr($parts[0], '-_', '+/'), true);
        if ($compressed === false) {
            return null;
        }
        $decoded = @gzuncompress($compressed, 1048576);
        if ($decoded === false) {
            return null;
        }
        try {
            $payload = json_decode($decoded, true, 64, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            return null;
        }
        if (
            ($payload['version'] ?? null) !== 1 ||
            ($payload['townId'] ?? null) !== $townId ||
            !is_array($payload['state'] ?? null) ||
            !is_array($payload['context'] ?? null) ||
            !self::integer($payload['sequence'] ?? null) ||
            !is_string($payload['epoch'] ?? null)
        ) {
            return null;
        }
        return $payload;
    }
    private function seal(
        array $incoming,
        array $context,
        string $epoch,
        int $ack,
        string $status,
        string $townId,
    ): object {
        if (isset($context['honours'])) {
            $context['honours'] = Honours::encodeCounts($context['honours']);
        }
        $context['wins'] = $this->countedWins($context, $epoch, $ack);
        $incoming['integrity'] = [
            'version' => 1,
            'epoch' => $epoch,
            'baseSequence' => $ack,
            'actions' => [],
            'status' => $status,
            'context' => $context,
        ];
        $incoming['integrity']['checkpoint'] = $this->signedCheckpoint(
            $this->normalized($incoming),
            $context,
            $epoch,
            $ack,
            $townId,
        );
        $json = json_encode(self::wire($incoming), JSON_THROW_ON_ERROR);
        if (strlen($json) > 1048576) {
            throw new ApiError(
                413,
                'A town save including its recovery checkpoint must be smaller than 1 MB. Your local copy is safe.',
            );
        }
        return json_decode($json, false, 64, JSON_THROW_ON_ERROR);
    }
    /**
     * PHP's associative decode loses the distinction between {} and []. Keep the wire
     * schema explicit so an untouched cloud backup can upload again.
     */
    private static function wire(array $profile): array
    {
        foreach (['records', 'continuousRecords'] as $key) {
            $profile[$key] = (object) $profile[$key];
        }
        foreach (
            [
                'buildings',
                'buildingEras',
                'buildingEraLevels',
                'projects',
                'events',
                'lastCollections',
            ]
            as $key
        ) {
            if (isset($profile['town'][$key])) {
                $profile['town'][$key] = (object) $profile['town'][$key];
            }
        }
        return $profile;
    }
    /** The replayed state the last rejected upload was compared with, if it got that far. */
    public function expected(): ?array
    {
        return $this->expected;
    }
    /** A save as the replay compares it, with powers by ID; null when it cannot be read. */
    public function comparable(object $profile): ?array
    {
        try {
            $this->ready();
            return $this->normalized(self::arrayOf($profile));
        } catch (\Throwable) {
            return null;
        }
    }
    /**
     * Seals a save an admin edited from a sync comparison (a comparable state) as an
     * unverified baseline on the latest checkpoint's journal, so the owner's game loads
     * it and keeps syncing from there. Money is observed, never held.
     */
    public function adminReset(
        array $state,
        object $latest,
        int $now,
        string $townId,
        ?int $previousServerAt = null,
    ): object {
        $this->ready();
        $state = self::profileOf($state);
        $anchor = $this->journal(self::arrayOf($latest)['integrity'] ?? null);
        unset($state['integrity']);
        $profile = json_decode(
            json_encode(self::wire($state), JSON_THROW_ON_ERROR),
            false,
            64,
            JSON_THROW_ON_ERROR,
        );
        $this->validate($profile);
        if (!$anchor) {
            return $profile;
        }
        $this->townId = $townId;
        $this->winGeneration = $this->nextGeneration(self::arrayOf($latest));
        $context = $this->honourCounters(
            $anchor['context'] ?? [],
            $state['town'],
            $anchor['context'] ?? [],
        );
        $context = $this->moneyContext(
            $context,
            $anchor['context'] ?? [],
            $now,
            $previousServerAt,
            [],
            new MoneyBudget('observe'),
        );
        return $this->seal(
            self::arrayOf($profile),
            $context,
            $anchor['epoch'],
            $anchor['baseSequence'],
            'baseline',
            $townId,
        );
    }
    /**
     * Seals the uploaded town as an unverified baseline without replaying its rewards.
     * Run identity and continuous credit survive pruning so the next normal receipt can
     * still reconcile; Town Honours counters never fall below the latest cloud save's.
     */
    private function baseline(
        array $incoming,
        array $journal,
        array $context,
        int $now,
        string $townId,
        ?array $latest = null,
        ?int $previousServerAt = null,
        ?MoneyBudget $budget = null,
    ): object {
        // A previous server may have sealed a continuous start without a museum.
        if (
            ($context['run']['mode'] ?? null) === 'continuous' &&
            !$this->canPlayContinuous($incoming, $context['run']['levelId'] ?? null)
        ) {
            unset($context['run']);
        }
        // Enrollment may happen during an offline puzzle, and a testing upload during a run.
        foreach ($journal['actions'] as $action) {
            $data = $action['data'];
            if (
                $action['kind'] === 'run-start' &&
                self::integer($data['runId'] ?? null, 1) &&
                (($data['mode'] ?? null) === 'normal' ||
                    (($data['mode'] ?? null) === 'continuous' &&
                        $this->canPlayContinuous($incoming, $data['levelId'] ?? null)))
            ) {
                $context['run'] = [
                    'runId' => $data['runId'],
                    'mode' => $data['mode'],
                    'levelId' => $data['levelId'] ?? null,
                    'credited' => 0,
                    'replay' =>
                        $data['mode'] === 'normal' &&
                        self::integer($data['levelId'] ?? null, 1) &&
                        isset($incoming['records'][$data['levelId']]) &&
                        $this->canReplay($incoming, $data['clientBuild'] ?? null),
                ];
            } elseif (
                $action['kind'] === 'continuous' &&
                ($context['run']['mode'] ?? null) === 'continuous' &&
                $context['run']['runId'] === ($data['runId'] ?? null) &&
                $context['run']['levelId'] === ($data['levelId'] ?? null) &&
                self::integer($data['jewels'] ?? null)
            ) {
                if (($data['moonstoneVersion'] ?? null) === 2) {
                    $context['run']['moonstoneJewels'] = max(
                        $context['run']['moonstoneJewels'] ?? 0,
                        $data['jewels'],
                    );
                }
                $context['run']['credited'] = max(
                    $context['run']['credited'],
                    min(
                        $this->rules['rewards']['continuousCoinCap'],
                        floor($data['jewels'] / 10) *
                            $this->rules['levels'][$data['levelId']]['miningMultiplier'],
                    ),
                );
                if (array_key_exists('honours', $data)) {
                    $this->creditContinuous($context, $data['levelId'], $data, false);
                }
            } elseif (
                $action['kind'] === 'victory' &&
                isset($context['run']) &&
                $context['run']['runId'] === ($data['runId'] ?? null)
            ) {
                unset($context['run']);
            }
        }
        if (
            isset($context['run']) &&
            ($context['run']['runId'] !== ($incoming['issuedRun'] ?? 0) ||
                $context['run']['runId'] <= ($incoming['settledRun'] ?? 0))
        ) {
            unset($context['run']);
        }
        $context = $this->honourCounters($context, $incoming['town'], $latest);
        $context = $this->moneyContext($context, $latest, $now, $previousServerAt, [], $budget);
        return $this->seal(
            $incoming,
            $context,
            $journal['epoch'],
            $journal['baseSequence'] + count($journal['actions']),
            'baseline',
            $townId,
        );
    }
    /** The caller holds the account transaction lock before comparing checkpoints. */
    /**
     * An ordinary save: replays like accept(), but never refuses the upload over a
     * disagreement. An action that fails its check is skipped, a gap in the journal
     * resumes from the cloud checkpoint, and every protected value is taken from the
     * replay. Each skip or correction is a finding. With findings, the saved profile is
     * the upload with the replay's protected values, which the owner's game adopts.
     * Structural problems (an unreadable save or journal, unknown rules, a device clock
     * ahead of the server) are still refused.
     */
    public function reconcile(
        object $profile,
        ?object $previous,
        int $now,
        string $townId = '',
        ?int $previousServerAt = null,
    ): object {
        $this->tolerant = true;
        $this->findings = [];
        $this->favourable = false;
        $this->changed = false;
        $this->expected = null;
        try {
            return $this->accept($profile, $previous, $now, false, [], $townId, $previousServerAt);
        } finally {
            $this->tolerant = false;
        }
    }
    /** @return list<array<string, mixed>> What the last reconcile() skipped or corrected. */
    public function findings(): array
    {
        return $this->findings;
    }
    /** Whether the last reconciled upload was saved with other protected values than it sent. */
    public function changed(): bool
    {
        return $this->changed;
    }
    /** Whether a restore matches a stored history snapshot or carries this town's checkpoint. */
    private function knownRestore(
        array $incoming,
        ?array $journal,
        array $history,
        string $townId,
    ): bool {
        if ($journal && isset($journal['checkpoint'])) {
            $signed = $this->readCheckpoint($journal['checkpoint'], $townId);
            if (
                $signed &&
                $signed['epoch'] === $journal['epoch'] &&
                $signed['sequence'] === $journal['baseSequence']
            ) {
                return true;
            }
        }
        // A snapshot saved under a newer schema is not a save this town held under the
        // incoming one, so matching its protected state must not write it back older.
        $schema = $incoming['schemaVersion'] ?? 2;
        $restored = $this->protected($this->normalized($incoming));
        foreach ($history as $entry) {
            $snapshot = self::arrayOf($entry);
            if (
                ($snapshot['schemaVersion'] ?? 2) <= $schema &&
                self::same($this->protected($this->normalized($snapshot)), $restored)
            ) {
                return true;
            }
        }
        return false;
    }
    /** Whether the last reconciled upload claimed more than the replay in any resource. */
    public function favourable(): bool
    {
        return $this->favourable;
    }
    public function accept(
        object $profile,
        ?object $previous,
        int $now,
        bool $resolve = false,
        array $history = [],
        string $townId = '',
        ?int $previousServerAt = null,
    ): object {
        $this->validate($profile);
        $this->townId = $townId;
        $this->uploadBuild = self::clientBuild($profile);
        $incoming = self::arrayOf($profile);
        $journal = $this->journal($incoming['integrity'] ?? null);
        $old = $previous ? self::arrayOf($previous) : null;
        $this->winGeneration = $resolve ? $this->nextGeneration($old) : $this->foreignGeneration();
        // A client that writes an older format than the stored save cannot understand it (from
        // schema 3: Moon resources, 4: stored production, 5: eras a 1.2 client does not know,
        // 6: levels 607–690, 7: The Starward Passage and The Returning Spring), so its upload would
        // fold the town back. Schema 2 saves predate the guard.
        // A restore the player chose is the exception once it proves to be a save this town
        // already held: a stored history snapshot or a signed checkpoint of this town.
        $oldSchema = $old['schemaVersion'] ?? 2;
        if (
            $oldSchema >= 3 &&
            ($incoming['schemaVersion'] ?? 2) < $oldSchema &&
            !($resolve && $this->knownRestore($incoming, $journal, $history, $townId))
        ) {
            self::incompatible();
        }

        $anchor = $old ? $this->journal($old['integrity'] ?? null) : null;
        if (!$anchor) {
            if (!$journal) {
                return $profile;
            }
            $clientAt = self::integer($journal['clientAt'] ?? null) ? $journal['clientAt'] : $now;
            // clientAt is stamped when the upload is queued, so a delayed delivery looks
            // like a slow clock. Only a device ahead of the server needs an allowance.
            // Town Honours counters start from the client's own, like the rest of this
            // unverified historical baseline; later credit comes from the replay.
            return $this->baseline(
                $incoming,
                $journal,
                [
                    'clockOffset' => max(0, $clientAt - $now),
                    'honours' => $incoming['honours']['counts'] ?? null,
                ],
                $now,
                $townId,
            );
        }
        if (!$journal) {
            if ($resolve) {
                foreach ($history as $entry) {
                    if (
                        self::same(
                            $this->protected($this->normalized(self::arrayOf($entry))),
                            $this->protected($this->normalized($incoming)),
                        )
                    ) {
                        return $this->seal(
                            $incoming,
                            $this->honourCounters(
                                $this->moneyContext(
                                    $anchor['context'] ?? [],
                                    $anchor['context'] ?? [],
                                    $now,
                                    $previousServerAt,
                                    [],
                                ),
                                $incoming['town'],
                            ),
                            $anchor['epoch'],
                            $anchor['baseSequence'],
                            'baseline',
                            $townId,
                        );
                    }
                }
            }
            if ($this->tolerant) {
                return $this->resume($incoming, $old, $anchor, $now, $previousServerAt, [
                    'kind' => 'journal',
                    'check' => 'missing',
                    'server' => $anchor['baseSequence'],
                ]);
            }
            self::mismatch('integrity');
        }
        $candidate = $old;
        $checkpoint = $anchor;
        $historical = false;
        $signedState = null;
        if ($resolve && isset($journal['checkpoint'])) {
            $signed = $this->readCheckpoint($journal['checkpoint'], $townId);
            if (
                !$signed ||
                $signed['epoch'] !== $journal['epoch'] ||
                $signed['sequence'] !== $journal['baseSequence']
            ) {
                self::mismatch('recovery.checkpoint');
            }
            $signedProfile = $this->landmarks($signed, (string) $journal['checkpoint'], [
                $previous,
                ...$history,
            ]);
            $signedProfile['powers'] = array_map(
                fn($id, $quantity) => ['id' => $id, 'quantity' => $quantity],
                array_keys($signedProfile['powers']),
                array_values($signedProfile['powers']),
            );
            // A signed older backup gains newly introduced zero-level plots through
            // the same defaults as the client; adding an era must not break recovery.
            $signedState = $this->normalized($signedProfile);
            $checkpoint = ['baseSequence' => $signed['sequence'], 'context' => $signed['context']];
            $historical = true;
        }
        if (
            $journal['epoch'] !== $anchor['epoch'] ||
            $journal['baseSequence'] > $anchor['baseSequence']
        ) {
            if ($this->tolerant) {
                return $this->resume($incoming, $old, $anchor, $now, $previousServerAt, [
                    'kind' => 'journal',
                    'check' => $journal['epoch'] !== $anchor['epoch'] ? 'epoch' : 'ahead',
                    'server' => $anchor['baseSequence'],
                    'client' => $journal['baseSequence'],
                ]);
            }
            if (!$resolve) {
                self::mismatch('integrity.epoch');
            }
            if ($signedState === null) {
                $candidate = null;
            } else {
                $candidate = $old;
            }
            foreach ([$previous, ...$history] as $entry) {
                if (
                    self::same(
                        $this->protected($this->normalized(self::arrayOf($entry))),
                        $this->protected($this->normalized($incoming)),
                    )
                ) {
                    $candidate = self::arrayOf($entry);
                    break;
                }
            }
            if (!$candidate) {
                self::mismatch('recovery');
            }
            // An exact known snapshot may rotate the journal; invented epochs cannot.
            if ($signedState === null) {
                return $this->seal(
                    $incoming,
                    $this->honourCounters(
                        $this->moneyContext(
                            $candidate['integrity']['context'] ?? ($anchor['context'] ?? []),
                            $anchor['context'] ?? [],
                            $now,
                            $previousServerAt,
                            [],
                        ),
                        $candidate['town'],
                        $anchor['context'] ?? [],
                    ),
                    $journal['epoch'],
                    $journal['baseSequence'] + count($journal['actions']),
                    'tracked',
                    $townId,
                );
            }
        }
        if (
            $signedState === null &&
            $journal['baseSequence'] < $anchor['baseSequence'] &&
            $resolve
        ) {
            foreach ($history as $entry) {
                $data = self::arrayOf($entry);
                $meta = $data['integrity'] ?? null;
                if (
                    ($meta['epoch'] ?? null) === $journal['epoch'] &&
                    ($meta['baseSequence'] ?? null) === $journal['baseSequence']
                ) {
                    $candidate = $data;
                    $checkpoint = $meta;
                    $historical = true;
                    break;
                }
            }
        }
        if (
            $this->tolerant &&
            $journal['baseSequence'] + count($journal['actions']) < $anchor['baseSequence']
        ) {
            return $this->resume($incoming, $old, $anchor, $now, $previousServerAt, [
                'kind' => 'journal',
                'check' => 'behind',
                'server' => $anchor['baseSequence'],
                'client' => $journal['baseSequence'] + count($journal['actions']),
            ]);
        }
        $state = $signedState ?? $this->normalized($candidate);
        // Every town tracked before Town Honours starts its counters from its checkpoint.
        $context = $this->honourCounters($checkpoint['context'] ?? [], $state['town']);
        $ack = $checkpoint['baseSequence'];
        $wins = $this->countedWins($context, $journal['epoch'], $ack);
        // An older pre-guard signature retains the latest allowance. Its historical
        // money is unverified; only its newly replayed sources are charged here.
        $context['moneyGross'] ??= $anchor['context']['moneyBudget']['highWater'] ?? 0;
        $sources = ['mintedCoins' => 0, 'reservedCoins' => 0, 'maxMultiplier' => 1];
        foreach ($journal['actions'] as $action) {
            if ($action['sequence'] <= $ack) {
                continue;
            }
            if ($action['sequence'] !== $ack + 1) {
                self::mismatch('integrity.sequence');
            }
            // A failed check leaves no partial effect: a skipped action changes nothing.
            $before = [$state, $context, $sources];
            try {
                $this->applyAccounted(
                    $state,
                    $context,
                    $action['kind'],
                    $action['data'],
                    $now,
                    $sources,
                );
            } catch (ApiError $error) {
                $finding = self::actionFinding($action, $error);
                if (!$this->tolerant || $finding === null) {
                    throw $finding === null ? $error : self::described($error, $finding);
                }
                [$state, $context, $sources] = $before;
                $this->note($finding);
                $ack = $action['sequence'];
                continue;
            }
            $ack = $action['sequence'];
            if ($action['kind'] === 'victory') {
                $wins = self::countWin($wins, $action, $action['data']['runId']);
            }
        }
        if (
            !$historical &&
            $journal['baseSequence'] + count($journal['actions']) < $anchor['baseSequence']
        ) {
            self::mismatch('integrity.sequence');
        }
        $target = $this->normalized($incoming);
        $this->settle($state, $context, $target, $now);
        $changed = $this->compare($state, $target);
        if ($this->findings && $this->expected === null) {
            // Only skipped actions without effect: still show what the replay reached.
            $this->expected = array_diff_key($state, ['integrity' => true]);
        }
        if ($changed) {
            $this->favourable = $this->claimsMore($target, $state);
        }
        $context = $this->honourCounters(
            $this->moneyContext(
                $context,
                $anchor['context'] ?? [],
                $now,
                $previousServerAt,
                $sources,
            ),
            $state['town'],
            $anchor['context'] ?? [],
        );
        $sealed = $historical ? $ack : max($anchor['baseSequence'], $ack);
        $context['wins'] = $wins;
        return $this->seal(
            $changed ? $this->corrected($target, $state) : $incoming,
            $context,
            $journal['epoch'],
            $sealed,
            'tracked',
            $townId,
        );
    }
    /**
     * A journal that cannot continue from the cloud checkpoint (missing, from another
     * epoch, or starting after or ending before it) replays nothing: the protected
     * values resume from the cloud save, the upload keeps the rest.
     */
    private function resume(
        array $incoming,
        array $old,
        array $anchor,
        int $now,
        ?int $previousServerAt,
        array $finding,
    ): object {
        $this->note($finding);
        $this->changed = true;
        $state = $this->normalized($old);
        $target = $this->normalized($incoming);
        $context = $anchor['context'] ?? [];
        $this->settle($state, $context, $target, $now);
        $this->compare($state, $target);
        $this->expected = array_diff_key($state, ['integrity' => true]);
        $this->favourable = $this->claimsMore($target, $state);
        $context = $this->honourCounters(
            $this->moneyContext($context, $anchor['context'] ?? [], $now, $previousServerAt, []),
            $state['town'],
            $anchor['context'] ?? [],
        );
        return $this->seal(
            $this->corrected($target, $state),
            $context,
            $anchor['epoch'],
            $anchor['baseSequence'],
            'tracked',
            $this->townId,
        );
    }
    /**
     * What a replayed state settles to before it is compared with an upload: a newer
     * game's Moonstone stock, continuous best scores that earn no coins, and the
     * unjournaled income reserve at the upload's checkpoint.
     */
    private function settle(array &$state, array &$context, array $target, int $now): void
    {
        if ($target['town']['moonstoneVersion'] === 2) {
            $this->migrateMoonstoneStock($state['town']);
        }
        // Continuous best scores are statistics. Once credited coins stop changing,
        // the frontend saves improvements without generating redundant coin actions.
        // A first score that earned no coins has no command either, and a later run
        // can reach the same upload, so it is accepted for any level open to replay.
        foreach ($target['continuousRecords'] as $level => $record) {
            if (
                isset($state['continuousRecords'][$level]) &&
                $record['coins'] === $state['continuousRecords'][$level]['coins'] &&
                ($record['score'] ?? 0) >= ($state['continuousRecords'][$level]['score'] ?? 0)
            ) {
                $state['continuousRecords'][$level]['score'] = $record['score'];
            } elseif (
                !isset($state['continuousRecords'][$level]) &&
                $record['coins'] === 0 &&
                $this->canPlayContinuous($state, (int) $level)
            ) {
                $state['continuousRecords'][$level] = array_diff_key($record, [
                    'moonstoneGems' => true,
                ]);
            }
        }
        // UI accrual is deliberately not journaled on every frame. Recalculate the
        // final reserve at its checkpoint, within the trusted server clock envelope.
        $at = $target['town']['income']['at'] ?? null;
        if ($at !== null && $at !== ($state['town']['income']['at'] ?? null)) {
            $this->accrue($state, $context, $at, $now);
        }
    }
    /**
     * Whether the upload's protected values differ from the replay. A strict replay
     * refuses the first difference; a tolerant one notes each and corrects them all.
     */
    private function compare(array $state, array $target): bool
    {
        $actual = $this->protected($target);
        $changed = false;
        foreach ($this->protected($state) as $field => $value) {
            if (!self::same($actual[$field], $value)) {
                $this->expected = array_diff_key($state, ['integrity' => true]);
                if (!$this->tolerant) {
                    self::mismatch(self::difference($value, $actual[$field], $field));
                }
                $this->differences($value, $actual[$field], $field);
                $changed = true;
            }
        }
        $this->changed = $this->changed || $changed;
        return $changed;
    }
    /** The finding for an action whose check failed, or null when it is not a replay check. */
    private static function actionFinding(array $action, ApiError $error): ?array
    {
        if (
            $error->status !== 422 ||
            !in_array(
                $error->details['code'] ?? null,
                ['save_integrity_mismatch', 'save_integrity_invalid'],
                true,
            )
        ) {
            return null;
        }
        $data = $action['data'];
        $subject = null;
        foreach (['buildingId', 'levelId', 'itemId', 'chestId', 'key', 'expectedEra'] as $key) {
            if (is_string($data[$key] ?? null) || is_int($data[$key] ?? null)) {
                $subject = is_string($data[$key]) ? mb_substr($data[$key], 0, 64) : $data[$key];
                break;
            }
        }
        return array_filter(
            [
                'kind' => mb_substr($action['kind'], 0, 64),
                'sequence' => $action['sequence'],
                'subject' => $subject,
                'check' => $error->details['check'] ?? null,
                'field' => $error->details['field'] ?? null,
                'server' => self::shown($error->details['server'] ?? null),
                'client' => self::shown($error->details['client'] ?? null),
                'at' => self::integer($data['at'] ?? null) ? $data['at'] : null,
            ],
            fn($value) => $value !== null,
        );
    }
    /** The refusal of a strict replay, naming the action it stopped at. */
    private static function described(ApiError $error, array $finding): ApiError
    {
        return new ApiError(
            $error->status,
            $error->getMessage(),
            $error->details + ['finding' => $finding],
        );
    }
    private function note(array $finding): void
    {
        if (count($this->findings) < self::MAX_FINDINGS) {
            $this->findings[] = $finding;
        }
    }
    /** Every protected value the upload disagrees with, as findings (bounded). */
    private function differences(mixed $expected, mixed $actual, string $path): void
    {
        if (count($this->findings) >= self::MAX_FINDINGS) {
            return;
        }
        // A map on both sides is compared entry by entry; anything else is one value.
        if (
            is_array($expected) &&
            is_array($actual) &&
            !array_is_list($expected) &&
            !array_is_list($actual)
        ) {
            foreach (array_unique([...array_keys($expected), ...array_keys($actual)]) as $key) {
                $server = $expected[$key] ?? null;
                $client = $actual[$key] ?? null;
                if (!self::same($server, $client)) {
                    $this->differences($server, $client, $path . '.' . $key);
                }
            }
            return;
        }
        // Map keys come from the upload: keep the path within the event's field column.
        $this->note([
            'kind' => 'value',
            'field' => mb_substr($path, 0, 255),
            'server' => self::shown($expected),
            'client' => self::shown($actual),
        ]);
    }
    /**
     * A value small and shallow enough to keep in a finding; anything larger or deeper
     * (an upload controls action data) is only summarized, so the log always decodes.
     */
    private static function shown(mixed $value): mixed
    {
        if (!is_array($value)) {
            return is_string($value) ? mb_substr($value, 0, 120) : $value;
        }
        $json = json_encode($value, 0, 8);
        return $json !== false && strlen($json) <= 400
            ? $value
            : ['summary' => count($value) . ' entries'];
    }
    /**
     * The upload with the replay's protected values. Fields the replay does not own
     * (cosmetics, presentation flags, extra record fields) stay as the game sent them.
     */
    private function corrected(array $target, array $state): array
    {
        foreach ([...self::PROTECTED_TOP, 'powers', 'shopStock', 'pendingChests'] as $key) {
            $target[$key] = $state[$key];
        }
        foreach (
            ['records' => self::RECORD_FIELDS, 'continuousRecords' => self::CONTINUOUS_FIELDS]
            as $key => $fields
        ) {
            $merged = [];
            foreach ($state[$key] as $level => $record) {
                $merged[$level] = array_replace(
                    array_diff_key($target[$key][$level] ?? [], array_flip($fields)),
                    $record,
                );
            }
            $target[$key] = $merged;
        }
        foreach ($this->protectedTown() as $key) {
            $target['town'][$key] = $state['town'][$key];
        }
        foreach (['areas', 'areaLevels'] as $key) {
            $value = $state['town']['personalisation'][$key] ?? [];
            if ($value !== [] || isset($target['town']['personalisation'])) {
                $target['town']['personalisation'][$key] = $value;
            }
        }
        $target = self::profileOf($target);
        $this->validate(
            json_decode(
                json_encode(self::wire($target), JSON_THROW_ON_ERROR),
                false,
                64,
                JSON_THROW_ON_ERROR,
            ),
        );
        return $target;
    }
    /** A normalized state with its bonuses listed again, as a save stores them. */
    private static function profileOf(array $state): array
    {
        $state['powers'] = array_map(
            fn($id, $quantity) => ['id' => $id, 'quantity' => $quantity],
            array_keys($state['powers']),
            array_values($state['powers']),
        );
        return $state;
    }
    /**
     * Whether the upload claimed more than the replay in any resource: money, moonstones,
     * hammers, bonuses, stars or building levels. Repeated, it flags a town for review.
     */
    private function claimsMore(array $target, array $state): bool
    {
        $totals = fn(array $p) => [
            $p['town']['coins'],
            $p['town']['moonstones'] ?? 0,
            $p['builderHammers'],
            array_sum($p['powers']),
            array_sum(array_map(fn($record) => $record['stars'] ?? 0, $p['records'])),
            array_sum(array_map('intval', $p['town']['buildings'])),
        ];
        foreach (array_map(null, $totals($target), $totals($state)) as [$client, $server]) {
            if ($client > $server) {
                return true;
            }
        }
        return false;
    }
    /**
     * Accepts one upload an admin let through after a false desync: the town is
     * re-baselined like enrollment instead of replayed, keeping the latest clock, run,
     * honours and money context. Money is observed, never held. A save that
     * is not tracked on both sides takes the normal path.
     */
    public function acceptOverride(
        object $profile,
        object $previous,
        int $now,
        string $townId,
        ?int $previousServerAt = null,
    ): object {
        $this->validate($profile);
        $this->townId = $townId;
        $this->uploadBuild = self::clientBuild($profile);
        $incoming = self::arrayOf($profile);
        $journal = $this->journal($incoming['integrity'] ?? null);
        $anchor = $this->journal(self::arrayOf($previous)['integrity'] ?? null);
        if (!$journal || !$anchor) {
            return $this->accept($profile, $previous, $now, false, [], $townId, $previousServerAt);
        }
        $this->winGeneration = $this->nextGeneration(self::arrayOf($previous));
        return $this->rebaseline(
            $incoming,
            $journal,
            $anchor,
            $now,
            $previousServerAt,
            new MoneyBudget('observe'),
        );
    }
    private function rebaseline(
        array $incoming,
        array $journal,
        array $anchor,
        int $now,
        ?int $previousServerAt,
        MoneyBudget $budget,
    ): object {
        $context = $anchor['context'] ?? [];
        $context['honours'] = $incoming['honours']['counts'] ?? null;
        return $this->baseline(
            $incoming,
            $journal,
            $context,
            $now,
            $this->townId,
            $anchor['context'] ?? [],
            $previousServerAt,
            $budget,
        );
    }
    /** Only for a historical row selected by an authorized server-side operation. */
    public function restoreKnownCheckpoint(
        object $historical,
        object $latest,
        int $now,
        string $townId,
        ?int $previousServerAt = null,
    ): object {
        $incoming = self::arrayOf($historical);
        $current = self::arrayOf($latest);
        $anchor = $this->journal($current['integrity'] ?? null);
        // Preserve pre-integrity admin recovery, including old diagnostic records
        // which were never enrolled under the current gameplay validation rules.
        if (!$anchor) {
            return $historical;
        }
        $this->ready();
        $this->winGeneration = $this->nextGeneration($current);
        $journal = $this->journal($incoming['integrity'] ?? null);
        if (!$journal) {
            // Pre-integrity diagnostics are not earned completions. Use the same
            // record normalization as the frontend before sealing this old branch,
            // so loading it cannot leave an unplayable or unsyncable checkpoint.
            $records = [];
            foreach ($this->rules['levels'] as $id => $definition) {
                $record = $incoming['records'][$id] ?? null;
                $stars = $record['stars'] ?? null;
                if (
                    !is_array($record) ||
                    !JsonNumber::finite($record['score'] ?? null, -PHP_FLOAT_MAX) ||
                    !JsonNumber::finite($stars, 1) ||
                    $stars > 3 ||
                    floor($stars) != (float) $stars
                ) {
                    continue;
                }
                $records[$id] = ['score' => max(0, $record['score']), 'stars' => (int) $stars];
                if (JsonNumber::finite($record['bestTimeMs'] ?? null, 0.000001)) {
                    $records[$id]['bestTimeMs'] = $record['bestTimeMs'];
                }
            }
            $incoming['records'] = $records;
        }
        $context = $this->honourCounters(
            $journal['context'] ?? ['clockOffset' => $anchor['context']['clockOffset'] ?? 0],
            $incoming['town'],
            $anchor['context'] ?? [],
        );
        $context = $this->moneyContext(
            $context,
            $anchor['context'] ?? [],
            $now,
            $previousServerAt,
            [],
            new MoneyBudget('observe'),
        );
        return $this->seal(
            $incoming,
            $context,
            $journal['epoch'] ?? $anchor['epoch'],
            $journal['baseSequence'] ?? $anchor['baseSequence'],
            $journal ? 'tracked' : 'baseline',
            $townId,
        );
    }
    /**
     * Adds the wins of a copy this device played while another save reached the cloud, one
     * after another, to that cloud save. The rest of the copy stays out: its purchases and
     * collections spent what the cloud save may no longer hold.
     *
     * Each win is counted at most once. The save remembers the wins it counted (`wins` in its
     * context); one it cannot tell apart from a counted win, or that was played before a
     * restore or a support edit, stays in the copy. The answers, in the journal's order:
     * `added`; `best`, for a level the save has and may not replay, such as one that both
     * completed for the first time: it only improves the record; `counted` before; `unknown`; `refused` by the rules of the game.
     *
     * @return array{profile: object|null, wins: list<string>} The changed save, or null.
     */
    public function carryWins(
        object $current,
        mixed $copy,
        int $now,
        string $townId,
        ?int $previousServerAt = null,
    ): array {
        $this->validate($current);
        $this->townId = $townId;
        $this->winGeneration = null;
        $old = self::arrayOf($current);
        $anchor = $this->journal($old['integrity'] ?? null);
        $journal = $this->journal(is_object($copy) ? self::arrayOf($copy) : null);
        $actions = $journal['actions'] ?? [];
        $played = array_filter($actions, fn($action) => $action['kind'] === 'victory');
        $signed = $this->readCheckpoint($journal['checkpoint'] ?? null, $townId);
        if (
            !$anchor ||
            !$journal ||
            !$signed ||
            $signed['epoch'] !== $journal['epoch'] ||
            $signed['sequence'] !== $journal['baseSequence'] ||
            $anchor['epoch'] !== $journal['epoch'] ||
            $this->winsForeign ||
            self::winGeneration(['integrity' => $signed]) !== self::winGeneration($old)
        ) {
            return [
                'profile' => null,
                'wins' => array_map(fn() => 'unknown', array_values($played)),
            ];
        }
        $builds = [];
        $prizes = [];
        foreach ($actions as ['kind' => $kind, 'data' => $data]) {
            $run = $data['runId'] ?? null;
            if (!self::integer($run)) {
                continue;
            }
            if ($kind === 'run-start') {
                $builds[$run] = $data['clientBuild'] ?? null;
            } elseif ($kind === 'chest-claim' && is_string($data['source'] ?? null)) {
                $prizes[$run][$data['source']] = $data['selection'] ?? null;
            }
        }
        $state = $this->normalized($old);
        $context = $this->honourCounters($anchor['context'] ?? [], $state['town']);
        $context['moneyGross'] ??= $context['moneyBudget']['highWater'] ?? 0;
        $counted = $this->countedWins($context, $anchor['epoch'], $anchor['baseSequence']);
        $sources = ['mintedCoins' => 0, 'reservedCoins' => 0, 'maxMultiplier' => 1];
        $answers = [];
        // What this device had completed before each win: only then was it a replay. The merged
        // town cannot tell, because the cloud's own win may be what opened its replays.
        $completed = $signed['state']['records'] ?? [];
        // The replay the server had let start, perhaps before new levels came. The list below
        // knows every win since then, so that start still pays once.
        $start = $signed['context']['run'] ?? null;
        $admitted =
            ($start['replay'] ?? false) && $signed['sequence'] >= $counted['from']
                ? $start['runId']
                : null;
        $finished = [];
        foreach ($played as $action) {
            $level = $action['data']['levelId'] ?? null;
            $replay = is_int($level) && isset($completed[$level]);
            if (is_int($level)) {
                $completed[$level] = true;
            }
            if (in_array($action['id'], array_column($counted['ids'], 1), true)) {
                $answers[] = 'counted';
                continue;
            }
            if ($action['sequence'] <= $counted['from']) {
                $answers[] = 'unknown';
                continue;
            }
            $before = [$state, $context, $sources];
            $run = $action['data']['runId'] ?? 0;
            // A start is good for one win.
            if (in_array($run, $finished, true)) {
                $answers[] = 'refused';
                continue;
            }
            $finished[] = $run;
            $resumed =
                $replay &&
                $run === $admitted &&
                $start['levelId'] === $level &&
                !in_array($run, array_column($counted['ids'], 2), true);
            try {
                $answers[] = $this->carryWin(
                    $state,
                    $context,
                    $action['data'],
                    $replay,
                    $resumed,
                    $builds[$run] ?? self::clientBuild((object) ['integrity' => $copy]),
                    $prizes[$run] ?? [],
                    $now,
                    $sources,
                );
                $counted = self::countWin($counted, $action, $resumed ? $run : null);
            } catch (ApiError) {
                [$state, $context, $sources] = $before;
                $answers[] = 'refused';
            }
        }
        $added = count(array_intersect($answers, ['added', 'best']));
        if (!$added) {
            return ['profile' => null, 'wins' => $answers];
        }
        // The puzzle the cloud save was in, on whichever device, is older than these wins.
        unset($context['run']);
        $context = $this->honourCounters(
            $this->moneyContext(
                $context,
                $anchor['context'] ?? [],
                $now,
                $previousServerAt,
                $sources,
            ),
            $state['town'],
            $anchor['context'] ?? [],
        );
        // Above every win it remembers: what is played next must be numbered after them.
        $sealed = max(
            $anchor['baseSequence'] + $added,
            ...array_map(fn($win) => $win[0], $counted['ids']),
        );
        $context['wins'] = $counted;
        $this->migrateMoonstoneStock($state['town']);
        // Only a game of this format sends wins, and they may hold what an older one drops. That
        // one then opens the save read-only.
        $target =
            ['schemaVersion' => $this->rules['profileSchemaVersion']] + $this->normalized($old);
        $target['town'] = TownPersonalisation::advanceWorks(
            $target['town'],
            $state['town']['completedRuns'] - $target['town']['completedRuns'],
        );
        return [
            'profile' => $this->seal(
                $this->corrected($target, $state),
                $context,
                $anchor['epoch'],
                $sealed,
                'tracked',
                $townId,
            ),
            'wins' => $answers,
        ];
    }
    /**
     * One win of an older copy, as the next run of the current state: the same rules pay it,
     * at the current town's terms. Its chests are rolled and opened as the player did.
     *
     * @param bool $replay Whether this device had completed the level before.
     * @param bool $resumed Whether the server had accepted the start of this replay.
     * @param array<string, mixed> $opened What was picked from each opened chest, by source.
     */
    private function carryWin(
        array &$state,
        array &$context,
        array $win,
        bool $replay,
        bool $resumed,
        ?string $build,
        array $opened,
        int $now,
        array &$sources,
    ): string {
        $level = $this->count($win['levelId'] ?? null, 'levelId');
        if (!$this->unlocked($state, $level)) {
            self::mismatch('victory');
        }
        $record = $state['records'][$level] ?? null;
        if ($record && !($resumed || ($replay && $this->canReplay($state, $build)))) {
            // Both devices completed this level for the first time: it pays once.
            $targets = $this->victoryTargets($this->rules['levels'][$level], $win);
            $state['records'][$level] = $this->bestRecord($record, $targets, $win);
            return 'best';
        }
        $run = $state['issuedRun'] + 1;
        $state['issuedRun'] = $run;
        $context['run'] = [
            'runId' => $run,
            'mode' => 'normal',
            'levelId' => $level,
            'credited' => 0,
            'replay' => (bool) $record,
        ];
        $slots =
            $this->rules['shop']['slotsByStage'][$state['town']['buildings']['shop'] ?? 0] ?? 0;
        $stock = $win['shopStock'] ?? null;
        if (!is_array($stock) || count($stock) !== $slots) {
            $stock = array_map(
                fn($id) => ['id' => $id, 'sold' => false],
                array_slice($this->rules['powers'], 0, $slots),
            );
        }
        $waiting = $state['pendingChests'];
        $this->carrying = true;
        try {
            $this->applyAccounted(
                $state,
                $context,
                'victory',
                [
                    'runId' => $run,
                    'at' => $now,
                    'shopStock' => $stock,
                    'shopVisit' => $state['shopVisit'] + 1,
                ] + $win,
                $now,
                $sources,
            );
        } finally {
            $this->carrying = false;
        }
        // One left unopened gives what it was rolled with: only the last run's can wait.
        foreach (array_slice($state['pendingChests'], count($waiting)) as $chest) {
            $this->applyAccounted(
                $state,
                $context,
                'chest-claim',
                ['chestId' => $chest['id'], 'selection' => $opened[$chest['source']] ?? null],
                $now,
                $sources,
            );
        }
        // Unopened chests belong to a save's last run, so the cloud save's own move along.
        foreach ($state['pendingChests'] as $index => $chest) {
            $state['pendingChests'][$index] =
                ['id' => $run . '-' . $chest['source'], 'runId' => $run] + $chest;
        }
        return 'added';
    }
    /**
     * The roll of a carried win's chest: its own, unless this town's next chest is a promised
     * builder hammer or has no room for it.
     */
    private function carriedRoll(array $state, string $rolled): string
    {
        if ($state['chestsWithoutBuilderHammer'] >= 9) {
            $rolled = 'builder-hammer';
        }
        $hammer = $rolled === 'builder-hammer';
        if (!$hammer && !isset($state['powers'][$rolled])) {
            return $rolled;
        }
        $promised = array_filter(
            $state['pendingChests'],
            fn($chest) => $chest['items'][0]['id'] === $rolled,
        );
        $fits =
            ($hammer ? $state['builderHammers'] : $state['powers'][$rolled]) + count($promised) <
            ($hammer
                ? $this->rules['rewards']['hammerCapacity']
                : $this->powerCapacity($state['town']));
        return $fits ? $rolled : 'coins';
    }
    /**
     * Where the stored save stands: its revision, and the last revision a server wrote that
     * keeps the list of counted wins (`towns.wins_revision`), null when none did yet. When they
     * differ, an older server saved or restored the town since, and only the database can tell.
     */
    public function winsCounted(int $revision, ?int $counted): self
    {
        $this->revision = $revision;
        $this->winsForeign = $counted !== null && $counted !== $revision;
        return $this;
    }
    /** After a restore or a support edit. Revisions only rise, so no generation returns. */
    private function nextGeneration(?array $latest): int
    {
        return max($this->revision, self::winGeneration($latest)) + 1;
    }
    /** After an older server wrote; null while the list continues. */
    private function foreignGeneration(): ?int
    {
        return $this->winsForeign ? $this->revision : null;
    }
    /**
     * The wins a save counted, newest last: `ids` holds [sequence, id] and the run of a win
     * whose start the server had accepted, and is complete after `from`. A new list vouches for nothing up to the save's own sequence. A copy from
     * another `generation` is older than a restore, a support edit or an older server's save.
     *
     * @return array{epoch: string, generation: int, from: int, ids: list<array{0: int, 1: string, 2?: int}>}
     */
    private function countedWins(array $context, string $epoch, int $sequence): array
    {
        $wins = $context['wins'] ?? null;
        if ($this->winGeneration === null && is_array($wins) && $wins['epoch'] === $epoch) {
            return $wins;
        }
        return [
            'epoch' => $epoch,
            'generation' => $this->winGeneration ?? ($wins['generation'] ?? 0),
            'from' => $sequence,
            'ids' => [],
        ];
    }
    private static function winGeneration(?array $save): int
    {
        return $save['integrity']['context']['wins']['generation'] ?? 0;
    }
    /** @param int|null $run The run, when the server had let it start: that start is used now. */
    private static function countWin(array $wins, array $action, ?int $run): array
    {
        $wins['ids'][] = [$action['sequence'], $action['id'], ...$run === null ? [] : [$run]];
        if (count($wins['ids']) > self::COUNTED_WINS) {
            // Everything up to the forgotten win is no longer vouched for.
            $sequences = array_column($wins['ids'], 0);
            $oldest = array_search(min($sequences), $sequences, true);
            $wins['from'] = max($wins['from'], $sequences[$oldest]);
            array_splice($wins['ids'], $oldest, 1);
        }
        return $wins;
    }
    /**
     * The branch's Town Honours counters, seeded from its town where they predate them.
     * With the latest cloud context they never fall below its counters, so recovery,
     * restores and replays of already credited actions neither lose nor double-count.
     */
    private function honourCounters(array $branch, array $town, ?array $latest = null): array
    {
        $counts = Honours::seed(
            Honours::counts($branch['honours'] ?? null),
            $town,
            $this->incidentId(),
        );
        $branch['honours'] =
            $latest === null
                ? $counts
                : Honours::maxCounts($counts, Honours::counts($latest['honours'] ?? null));
        return $branch;
    }
    private function moneyContext(
        array $branch,
        ?array $latest,
        int $now,
        ?int $previousServerAt,
        array $sources,
        ?MoneyBudget $budget = null,
    ): array {
        $branch['moneyGross'] ??= $latest['moneyBudget']['highWater'] ?? 0;
        $branch['moneyBudget'] = ($budget ?? new MoneyBudget())->reconcile(
            $latest['moneyBudget'] ?? null,
            (float) $branch['moneyGross'],
            $now,
            $previousServerAt,
            $sources,
        );
        return $branch;
    }
    private function bountyEntitlement(?array $event): int
    {
        if (
            !$event ||
            $event['seen'] ||
            in_array($event['kind'] ?? 'bandits', ['workshop-fire', 'storm-cleanup'], true) ||
            $event['outcome'] !== 'protected' ||
            $event['loss'] !== 0
        ) {
            return 0;
        }
        return min($event['gangSize'], $event['sheriffLevel'] * 2) *
            $this->rules['economy']['bountyPerCaptured'];
    }
    private function chestEntitlement(array $chest): int
    {
        // A later choice can differ from the rolled drop. Reserve the largest legal
        // catalog cash choice, with the chest's original economy version preserved.
        $maximum = 0;
        foreach (
            [...$this->rules['rewards']['chestDrops'], ...$this->rules['rewards']['coinTiers']]
            as $entry
        ) {
            $reward = $this->chestReward($entry['id'], $chest);
            $cash =
                $reward['kind'] === 'coins'
                    ? $reward['quantity']
                    : $reward['quantity'] * $this->rules['rewards']['overflowCoins'];
            $maximum = max($maximum, $cash);
        }
        return $maximum;
    }
    private function applyAccounted(
        array &$state,
        array &$context,
        string $kind,
        array $data,
        int $now,
        array &$sources,
    ): void {
        $coins = $state['town']['coins'];
        $pending = array_column($state['pendingChests'], 'id');
        $bounty = $this->bountyEntitlement($state['town']['events'][$this->incidentId()] ?? null);
        // The receipts that advance, settle or collect forge and workshop production.
        $produces = in_array(
            $kind,
            ['victory', 'continuous', 'forge-collect', 'building-finish', 'building-hammer'],
            true,
        );
        $production = $data['production'] ?? 1;
        if ($produces && !in_array($production, [1, 2], true)) {
            self::mismatch($kind . '.production');
        }
        $this->cappedProduction = $produces && $production === 1;
        try {
            $this->apply($state, $context, $kind, $data, $now);
        } finally {
            $this->cappedProduction = false;
        }
        $minted = 0;
        $reserved = 0;
        $cost = 0.0;
        $multiplier = 1;
        if (
            in_array($kind, ['victory', 'continuous', 'vip-spend', 'moonstone-sell'], true) ||
            $this->hiddenFindCommand($kind)
        ) {
            if (in_array($kind, ['victory', 'continuous'], true)) {
                $multiplier = max(1, $this->rules['levels'][$data['levelId']]['miningMultiplier']);
            }
            // These actions only add wallet money. Unlike a batch wallet delta,
            // this source delta cannot be hidden by later purchases or losses.
            $minted = max(0, $state['town']['coins'] - $coins);
            $cost = $minted / $multiplier;
        }
        foreach ($state['pendingChests'] as $chest) {
            if (!in_array($chest['id'], $pending, true)) {
                $cash = $this->chestEntitlement($chest);
                $factor = max(1, $this->rules['levels'][$chest['levelId']]['miningMultiplier']);
                $reserved += $cash;
                $cost += $cash / $factor;
                $multiplier = max($multiplier, $factor);
            }
        }
        // Newly protected encounters and later protection upgrades create bounty
        // entitlements. Seeing an accepted encounter merely transfers that value.
        $newBounty = max(
            0,
            $this->bountyEntitlement($state['town']['events'][$this->incidentId()] ?? null) -
                $bounty,
        );
        $reserved += $newBounty;
        $cost += $newBounty;
        $context['moneyGross'] += $cost;
        $sources['mintedCoins'] += $minted;
        $sources['reservedCoins'] += $reserved;
        if ($cost > 0) {
            $sources['maxMultiplier'] = max($sources['maxMultiplier'], $multiplier);
        }
    }
    /** How many of each bonus a save's town can store. */
    public function bonusCapacity(array $state): int
    {
        $this->ready();
        return $this->powerCapacity($state['town']);
    }
    private function powerCapacity(array $town): int
    {
        $r = $this->rules['rewards'];
        return $r['bonusCapacities'][min(3, $town['buildings']['armory'] ?? 0)] +
            ($town['buildings']['garage'] ?? 0) * $r['garageCapacityPerLevel'];
    }
    private function knownChestTerms(array $chest): bool
    {
        // From version 3 a chest also names the town era whose cap applies.
        $version = $chest['economyVersion'] ?? 1;
        return self::integer($version, 1) &&
            $version <= $this->rules['rewards']['chestEconomyVersion'] &&
            ($version < 3 ||
                (is_string($chest['era'] ?? null) && isset($this->rules['eras'][$chest['era']])));
    }
    private function chestReward(string $id, array $chest): ?array
    {
        return $this->reward(
            $id,
            (int) $chest['levelId'],
            (int) ($chest['economyVersion'] ?? 1),
            $chest['era'] ?? null,
        );
    }
    private function reward(string $id, int $level, int $version, ?string $era): ?array
    {
        $coins = $this->rules['levels'][$level]['chestCoins'][$version] ?? 0;
        if ($version >= 3) {
            $coins = min($coins, $this->rules['eras'][$era]['chestCoinCap'] ?? 0);
        }
        foreach (
            [...$this->rules['rewards']['chestDrops'], ...$this->rules['rewards']['coinTiers']]
            as $entry
        ) {
            if ($entry['id'] === $id) {
                return [
                    'id' => $id,
                    'kind' => $entry['kind'],
                    'quantity' =>
                        $entry['kind'] === 'coins'
                            ? (int) floor($coins * ($entry['scale'] ?? 1) + 0.5)
                            : $entry['quantity'],
                ];
            }
        }
        return null;
    }
    private function addCoins(array &$state, int|float $coins): void
    {
        $state['town']['coins'] = (int) min(
            JsonNumber::MAX_SAFE_INTEGER,
            $state['town']['coins'] + $coins,
        );
    }
    private function grant(array &$state, array $reward): void
    {
        $quantity = $reward['quantity'];
        $overflow = 0;
        if ($reward['kind'] === 'coins') {
            $this->addCoins($state, $quantity);
            return;
        }
        if ($reward['kind'] === 'builder-hammer') {
            $accepted = min(
                $quantity,
                max(0, $this->rules['rewards']['hammerCapacity'] - $state['builderHammers']),
            );
            $state['builderHammers'] += $accepted;
            $overflow = $quantity - $accepted;
        } elseif ($reward['kind'] === 'power' && isset($state['powers'][$reward['id']])) {
            $accepted = min(
                $quantity,
                max(0, $this->powerCapacity($state['town']) - $state['powers'][$reward['id']]),
            );
            $state['powers'][$reward['id']] += $accepted;
            $overflow = $quantity - $accepted;
        } else {
            self::mismatch('reward');
        }
        $this->addCoins($state, $overflow * $this->rules['rewards']['overflowCoins']);
    }
    private function unlocked(array $state, int $level): bool
    {
        if (!isset($this->rules['levels'][$level])) {
            return false;
        }
        for ($id = 1; $id <= $this->rules['levelCount']; $id++) {
            if (!isset($state['records'][$id])) {
                return $level <= $id;
            }
        }
        return true;
    }
    private function canPlayContinuous(array $state, mixed $level): bool
    {
        return ($state['town']['buildings']['museum'] ?? 0) &&
            self::integer($level, 1) &&
            $this->unlocked($state, $level);
    }
    private function canReplay(array $state, mixed $startBuild = null): bool
    {
        if ($state['town']['buildings']['museum'] ?? 0) {
            return true;
        }
        $end = $this->rules['levelCount'];
        $build = self::validBuild($startBuild) ?? $this->uploadBuild;
        if (self::sameRules($build, $this->rules['contentDigest']) === false) {
            // Each shipped campaign contains the earlier ones. A different build
            // may have finished the first even if another device played on.
            // A forged stamp can only open ordinary replays after that full prefix.
            $end = min([$end, ...$this->rules['campaignEnds'] ?? []]);
        }
        for ($id = 1; $id <= $end; $id++) {
            if (!isset($state['records'][$id])) {
                return false;
            }
        }
        return true;
    }
    private function chapter(array $records): int
    {
        $chapter = 0;
        foreach ($this->rules['chapters'] as $definition) {
            $start = $chapter * $this->rules['levelsPerChapter'] + 1;
            for ($id = $start; $id < $start + $this->rules['levelsPerChapter']; $id++) {
                if (!isset($records[$id])) {
                    return $chapter;
                }
            }
            $chapter++;
        }
        return $chapter;
    }
    private function count(mixed $value, string $field): int
    {
        if (!self::integer($value)) {
            self::mismatch($field);
        }
        return $value;
    }
    private function metric(mixed $value, string $field): int|float
    {
        if (!JsonNumber::finite($value)) {
            self::mismatch($field);
        }
        return $value;
    }
    private function payout(array $d, int $level): int
    {
        $e = $this->rules['economy'];
        $subtotal =
            $this->count($d['jewels'] ?? 0, 'jewels') +
            $this->count($d['bonusGems'] ?? 0, 'bonusGems') * $e['bonusGemCoins'];
        foreach (
            ['comboCounts' => $e['comboCoinStep'], 'multiMatchCounts' => $e['multiMatchCoinStep']]
            as $key => $step
        ) {
            foreach ($d[$key] ?? [] as $tier => $count) {
                if (!ctype_digit((string) $tier) || !self::integer($count)) {
                    self::mismatch($key);
                }
                if ((int) $tier >= 2) {
                    $subtotal += min(
                        JsonNumber::MAX_SAFE_INTEGER,
                        $count * ((int) $tier - 1) * $step,
                    );
                }
            }
        }
        return (int) min(
            JsonNumber::MAX_SAFE_INTEGER,
            $subtotal * $this->rules['levels'][$level]['miningMultiplier'],
        );
    }
    private function apply(array &$s, array &$context, string $kind, array $d, int $now): void
    {
        // Reject malformed nested data before using any supplied value as an array
        // key or calling a typed calculator, so hostile input remains a safe 422.
        $stringFields = match ($kind) {
            'power-spend', 'shop-buy' => ['itemId'],
            'building-buy', 'building-finish', 'building-hammer' => ['buildingId'],
            'chest-claim' => ['chestId'],
            'vip-spend' => ['key', 'buildingId'],
            'era-advance' => ['expectedEra'],
            default => ($this->hiddenFindCommand($kind)[1] ?? '') === 'visitor' ? ['receipt'] : [],
        };
        foreach ($stringFields as $key) {
            if (!is_string($d[$key] ?? null)) {
                self::mismatch($kind . '.' . $key);
            }
        }
        if ($kind === 'victory') {
            if (!is_array($d['chests'] ?? null)) {
                self::mismatch('victory.chests');
            }
            foreach ($d['chests'] as $chest) {
                if (
                    !is_array($chest) ||
                    !is_string($chest['source'] ?? null) ||
                    !is_string($chest['rewardId'] ?? null)
                ) {
                    self::mismatch('victory.chests');
                }
            }
            foreach (['comboCounts', 'multiMatchCounts'] as $key) {
                if (isset($d[$key]) && !is_array($d[$key])) {
                    self::mismatch($key);
                }
            }
            if (isset($d['chooseRewards']) && !is_bool($d['chooseRewards'])) {
                self::mismatch('chooseRewards');
            }
        }
        $find = $this->hiddenFindCommand($kind);
        if ($find) {
            $this->applyHiddenFind($s, $context, $kind, $find[0], $find[1], $d, $now);
            return;
        }
        switch ($kind) {
            case 'landmark-buy':
                // Purchase returns the entire town, including the authoritative
                // currency debit. Moonstones are replayed in this same command.
                if (
                    !is_array($d['purchases'] ?? null) ||
                    !array_is_list($d['purchases']) ||
                    count($d['purchases']) < 1 ||
                    count($d['purchases']) > 11
                ) {
                    self::mismatch('landmark-buy.purchases');
                }
                foreach ($d['purchases'] as $purchase) {
                    $next = is_array($purchase)
                        ? TownPersonalisation::purchase(
                            $s['town'],
                            $purchase,
                            $this->rules['eraOrder'],
                        )
                        : null;
                    if ($next === null) {
                        self::mismatch('landmark-buy');
                    }
                    $s['town'] = $next;
                }
                break;
            case 'run-start':
                $run = $this->count($d['runId'] ?? null, 'runId');
                $mode = $d['mode'] ?? 'normal';
                $level = $d['levelId'] ?? null;
                if (
                    $run !== $s['issuedRun'] + 1 ||
                    !in_array($mode, ['normal', 'continuous'], true) ||
                    ($mode === 'continuous' && !$this->canPlayContinuous($s, $level))
                ) {
                    self::mismatch('run-start');
                }
                if (
                    $mode === 'normal' &&
                    $level !== null &&
                    (!self::integer($level, 1) ||
                        !$this->unlocked($s, $level) ||
                        (isset($s['records'][$level]) &&
                            !$this->canReplay($s, $d['clientBuild'] ?? null)))
                ) {
                    self::mismatch('run-start.levelId');
                }
                if ($s['pendingChests']) {
                    self::mismatch('pendingChests');
                }
                $s['issuedRun'] = $run;
                $context['run'] = [
                    'runId' => $run,
                    'mode' => $mode,
                    'levelId' => $level,
                    'credited' => 0,
                    'replay' => $mode === 'normal' && isset($s['records'][$level]),
                ];
                break;
            case 'victory':
                $this->victory($s, $context, $d, $now);
                break;
            case 'continuous':
                $level = $this->count($d['levelId'] ?? null, 'levelId');
                $run = $context['run'] ?? null;
                if (
                    !$run ||
                    $run['runId'] !== ($d['runId'] ?? null) ||
                    $run['mode'] !== 'continuous' ||
                    $run['levelId'] !== $level ||
                    !$this->canPlayContinuous($s, $level)
                ) {
                    self::mismatch('continuous');
                }
                $previous = $s['continuousRecords'][$level] ?? ['coins' => 0, 'score' => 0];
                $cap = $this->rules['rewards']['continuousCoinCap'];
                $earned = min(
                    $cap,
                    floor($this->count($d['jewels'] ?? null, 'jewels') / 10) *
                        $this->rules['levels'][$level]['miningMultiplier'],
                );
                $delta = min($cap - $previous['coins'], max(0, $earned - $run['credited']));
                $context['run']['credited'] = max($run['credited'], $earned);
                $gems = $previous['moonstoneGems'] ?? 0;
                if (isset($d['moonstoneVersion'])) {
                    if ($d['moonstoneVersion'] !== 2) {
                        self::mismatch('continuous.moonstoneVersion');
                    }
                    $this->migrateMoonstoneStock($s['town']);
                    $observed = max($run['moonstoneJewels'] ?? 0, $d['jewels']);
                    $remaining = min(
                        $observed - ($run['moonstoneJewels'] ?? 0),
                        $this->rules['economy']['moonstones']['continuousGemsPerPuzzle'] *
                            $this->rules['economy']['moonstones']['continuousPuzzlesPerLevel'] -
                            $gems,
                    );
                    $perPuzzle = $this->rules['economy']['moonstones']['continuousGemsPerPuzzle'];
                    while (
                        $remaining > 0 &&
                        ($s['town']['buildings']['moonstoneWorkshop'] ?? 0) &&
                        !$this->moonstonesFull($s['town'], 2)
                    ) {
                        $used = min($remaining, $perPuzzle - ($gems % $perPuzzle));
                        $gems += $used;
                        $remaining -= $used;
                        if ($gems % $perPuzzle === 0) {
                            $this->advanceMoonstones($s['town'], 2);
                        }
                    }
                    $context['run']['moonstoneJewels'] = $observed;
                }
                $s['continuousRecords'][$level] = [
                    'coins' => (int) ($previous['coins'] + $delta),
                    'score' => max($previous['score'], $this->metric($d['score'] ?? null, 'score')),
                ];
                if ($gems) {
                    $s['continuousRecords'][$level]['moonstoneGems'] = $gems;
                }
                $this->addCoins($s, $delta);
                if (array_key_exists('honours', $d)) {
                    $this->creditContinuous($context, $level, $d);
                }
                break;
            case 'power-spend':
                $id = $d['itemId'] ?? '';
                if (!isset($s['powers'][$id])) {
                    self::mismatch('power-spend', 'unknown_item', null, $id);
                }
                if ($s['powers'][$id] < 1) {
                    self::mismatch('power-spend', 'none_left', $s['powers'][$id], 1);
                }
                $s['powers'][$id]--;
                break;
            case 'shop-buy':
                $id = $d['itemId'] ?? '';
                $item = null;
                foreach ($this->rules['shop']['items'] as $entry) {
                    if ($entry['id'] === $id) {
                        $item = $entry;
                    }
                }
                $offer = array_search($id, array_column($s['shopStock'], 'id'), true);
                if (!$item || !$s['town']['buildings']['shop']) {
                    self::mismatch('shop-buy', 'no_offer', null, $id);
                }
                if ($s['shopVisit'] !== ($d['visit'] ?? null)) {
                    self::mismatch('shop-buy', 'visit', $s['shopVisit'], $d['visit'] ?? null);
                }
                if ($offer === false || $s['shopStock'][$offer]['sold']) {
                    self::mismatch('shop-buy', 'sold_out');
                }
                if ($s['town']['coins'] < $item['price']) {
                    self::mismatch('shop-buy', 'coins', $s['town']['coins'], $item['price']);
                }
                if ($s['powers'][$id] >= $this->powerCapacity($s['town'])) {
                    self::mismatch(
                        'shop-buy',
                        'full',
                        $s['powers'][$id],
                        $this->powerCapacity($s['town']),
                    );
                }
                $s['town']['coins'] -= $item['price'];
                $this->grant($s, $item);
                $s['shopStock'][$offer]['sold'] = true;
                break;
            case 'shop-stock':
                $this->stock($s, $d['stock'] ?? null, $d['visit'] ?? null, false);
                break;
            case 'chest-claim':
                $index = array_search(
                    $d['chestId'] ?? '',
                    array_column($s['pendingChests'], 'id'),
                    true,
                );
                if ($index === false) {
                    self::mismatch('chest-claim', 'chest_missing');
                }
                $chest = $s['pendingChests'][$index];
                $selection = $d['selection'] ?? null;
                $allFull = $s['builderHammers'] >= $this->rules['rewards']['hammerCapacity'];
                foreach ($s['powers'] as $quantity) {
                    $allFull = $allFull && $quantity >= $this->powerCapacity($s['town']);
                }
                $chosen =
                    is_string($selection) &&
                    (!in_array($selection, ['coins-small', 'coins-big'], true) || $allFull)
                        ? $this->chestReward($selection, $chest)
                        : null;
                $this->grant($s, $chosen ?? $this->chestReward($chest['items'][0]['id'], $chest));
                array_splice($s['pendingChests'], $index, 1);
                break;
            case 'moonstone-collect':
                $this->clock($d['at'] ?? null, $context, $now);
                $town = &$s['town'];
                $version = $d['moonstoneVersion'] ?? 1;
                if ($version === 2) {
                    $this->migrateMoonstoneStock($town);
                } elseif ($version !== 1 || $town['moonstoneVersion'] !== 1) {
                    self::mismatch('moonstone-collect.version');
                }
                $amount = $town['moonstoneProduction'][$version === 2 ? 'stored' : 'charge'];
                if (isset($d['amount']) && $d['amount'] !== $amount) {
                    self::mismatch('moonstone-collect.amount');
                }
                $at = $d['at'] ?? null;
                if (
                    !$town['buildings']['moonstoneWorkshop'] ||
                    !$amount ||
                    !self::integer($at) ||
                    $this->cooldown($town, 'moonstoneWorkshop', $at) ||
                    $town['moonstonesEarned'] > JsonNumber::MAX_SAFE_INTEGER - $amount
                ) {
                    self::mismatch('moonstone-collect');
                }
                $this->earnMoonstones($town, $amount);
                if ($version === 2) {
                    $town['moonstoneProduction']['stored'] = 0;
                } else {
                    $town['moonstoneProduction'] = ['progress' => 0, 'charge' => 0];
                }
                $town['lastCollections']['moonstoneWorkshop'] = $at;
                return;
            case 'moonstone-sell':
                $amount = $d['amount'] ?? null;
                if (!self::integer($amount, 1) || $s['town']['moonstones'] < $amount) {
                    self::mismatch($kind);
                }
                $coins = $amount * $this->rules['economy']['moonstones']['saleCoins'];
                if (
                    !$s['town']['buildings']['moonstoneWorkshop'] ||
                    $coins > JsonNumber::MAX_SAFE_INTEGER - $s['town']['coins']
                ) {
                    self::mismatch($kind);
                }
                $this->addCoins($s, $coins);
                $s['town']['moonstones'] -= $amount;
                return;
            case 'forge-collect':
                $this->clock($d['at'] ?? null, $context, $now);
                if (
                    !$s['town']['buildings']['blacksmith'] ||
                    $s['town']['forge']['charge'] < 1 ||
                    $s['powers']['tnt'] >= $this->powerCapacity($s['town']) ||
                    $this->cooldown($s['town'], 'blacksmith', $d['at'])
                ) {
                    self::mismatch('forge-collect');
                }
                $amount = $this->cappedProduction
                    ? 1
                    : min(
                        $s['town']['forge']['charge'],
                        $this->powerCapacity($s['town']) - $s['powers']['tnt'],
                    );
                $s['town']['forge']['charge'] -= $amount;
                if ($this->cappedProduction) {
                    $s['town']['forge']['progress'] = 0;
                }
                $s['town']['lastCollections']['blacksmith'] = $d['at'];
                $s['powers']['tnt'] += $amount;
                $context['honours'] = Honours::credit($context['honours'], 'forge', $amount);
                break;
            case 'saloon-collect':
                $this->accrue($s, $context, $d['at'] ?? null, $now);
                if (
                    !$s['town']['buildings']['saloon'] ||
                    $this->cooldown($s['town'], 'saloon', $d['at'])
                ) {
                    self::mismatch('saloon-collect', 'cooldown');
                }
                $coins = min(
                    $s['town']['income']['stored'],
                    JsonNumber::MAX_SAFE_INTEGER - $s['town']['coins'],
                );
                if (!$coins) {
                    self::mismatch('saloon-collect', 'nothing_stored', 0);
                }
                $s['town']['income']['stored'] -= $coins;
                $this->addCoins($s, $coins);
                $s['town']['lastCollections']['saloon'] = $d['at'];
                break;
            case 'saloon-visitor':
                $visit = $this->count($d['visitAt'] ?? null, 'visitAt');
                if ($visit <= $s['town']['saloonVisitAt']) {
                    self::mismatch('saloon-visitor');
                }
                if ($s['town']['buildings']['saloon']) {
                    $this->accrue($s, $context, $d['at'] ?? null, $now);
                    $coins = min(
                        $s['town']['income']['stored'],
                        $this->incomeRate($s['town']),
                        JsonNumber::MAX_SAFE_INTEGER - $s['town']['coins'],
                    );
                    $this->addCoins($s, $coins);
                    $s['town']['income']['stored'] -= $coins;
                }
                $s['town']['saloonVisitAt'] = $visit;
                break;
            case 'vip-spend':
                $key = $d['key'] ?? null;
                $id = $d['buildingId'] ?? '';
                if (
                    !is_string($key) ||
                    strlen($key) > 160 ||
                    !preg_match('/^.{1,149}:[01]$/D', $key) ||
                    in_array($key, $s['vipReceipts'], true) ||
                    !in_array($id, $this->rules['economy']['vipBuildings'], true) ||
                    !($s['town']['buildings'][$id] ?? 0) ||
                    isset($s['town']['projects'][$id])
                ) {
                    self::mismatch('vip-spend');
                }
                $terms = $this->rules['economy']['vipSpend'];
                $version = array_key_exists('economyVersion', $d) ? $d['economyVersion'] : 0;
                if (
                    !is_int($version) ||
                    !array_key_exists($version, $terms['bases']) ||
                    $terms['depthRule'] !== 'highest-completed-normal-level'
                ) {
                    self::mismatch('vip-spend.economyVersion');
                }
                $multiplier = 1;
                if ($version > 0) {
                    $level = max([1, ...array_keys($s['records'])]);
                    $multiplier = $this->rules['levels'][$level]['miningMultiplier'] ?? 1;
                }
                $this->addCoins($s, $terms['bases'][$version] * $multiplier);
                $s['vipReceipts'] = array_slice([...$s['vipReceipts'], $key], -64);
                break;
            case 'building-buy':
            case 'building-finish':
            case 'building-hammer':
                $this->building($s, $context, $kind, $d, $now);
                break;
            case 'raid-encounter':
                $this->encounter($s, $context, $d, $now);
                break;
            case 'raid-bell':
                $event = &$s['town']['events'][$this->incidentId()];
                if (
                    !$event ||
                    $event['id'] !== ($d['raidId'] ?? null) ||
                    $event['seen'] ||
                    !empty($event['bellRung']) ||
                    $event['loss'] <= 0 ||
                    $this->service($s['town'], 'square') < 4
                ) {
                    self::mismatch('raid-bell');
                }
                $loss = (int) floor($event['loss'] / 2);
                $this->addCoins($s, $event['loss'] - $loss);
                $event['loss'] = $loss;
                $event['bellRung'] = true;
                $event['outcome'] = $loss ? 'stolen' : 'harmless';
                break;
            case 'raid-seen':
                $event = &$s['town']['events'][$this->incidentId()];
                if (!$event || $event['id'] !== ($d['raidId'] ?? null) || $event['seen']) {
                    self::mismatch('raid-seen');
                }
                $kind = $event['kind'] ?? 'bandits';
                $bounty =
                    !in_array($kind, ['workshop-fire', 'storm-cleanup'], true) &&
                    $event['outcome'] === 'protected' &&
                    $event['loss'] === 0
                        ? min($event['gangSize'], $event['sheriffLevel'] * 2) *
                            $this->rules['economy']['bountyPerCaptured']
                        : 0;
                $bounty = min($bounty, JsonNumber::MAX_SAFE_INTEGER - $s['town']['coins']);
                if (Honours::protectedIncident($event)) {
                    $context['honours'] = Honours::credit($context['honours'], 'guardian');
                }
                $event['seen'] = true;
                $event['bounty'] = $bounty;
                $this->addCoins($s, $bounty);
                break;
            case 'era-advance':
                $this->advanceEra($s, $d);
                break;
            case 'income-start':
                // An older town's earning saloon gets its first income checkpoint.
                if ($s['town']['income']['at'] !== null || !$this->incomeRate($s['town'])) {
                    self::mismatch('income-start');
                }
                $this->accrue($s, $context, $d['at'] ?? null, $now);
                break;
            default:
                self::incompatible();
        }
    }
    private function victoryTargets(array $definition, array $receipt): array
    {
        // Old boards can finish after a content deployment. Their thresholds are
        // accepted only as a complete tuple archived in the server's own catalog;
        // client-provided values never define an additional reward rule.
        $played = [
            $receipt['target'] ?? null,
            $receipt['starTarget'] ?? null,
            $receipt['speedTargetMs'] ?? null,
        ];
        foreach ($definition['compatibleTargets'] ?? [] as $targets) {
            if (
                self::same($played, [
                    $targets['chestTarget'],
                    $targets['starScoreTarget'],
                    $targets['speedTargetMs'],
                ])
            ) {
                return $targets;
            }
        }
        return $definition;
    }
    /** A level's record after a win: the best score, stars and time of both. */
    private function bestRecord(array $previous, array $targets, array $d): array
    {
        $score = $this->metric($d['score'] ?? null, 'score');
        $combo = $this->metric($d['combo'] ?? 0, 'combo');
        $elapsed = $d['elapsedMs'] ?? null;
        if ($elapsed !== null && !JsonNumber::finite($elapsed)) {
            self::mismatch('elapsedMs');
        }
        $target = $targets['starScoreTarget'];
        $stars =
            1 +
            (int) ($target > 0 && $score >= $target) +
            (int) ($combo >= $this->rules['economy']['starCascadeTarget'] ||
                ($target > 0 &&
                    $score >= ceil($target * $this->rules['economy']['starScoreMultiplier'])));
        $record = [
            'score' => max($previous['score'] ?? 0, $score),
            'stars' => max($previous['stars'] ?? 0, $stars),
        ];
        if ($elapsed > 0) {
            $record['bestTimeMs'] = min($previous['bestTimeMs'] ?? INF, $elapsed);
        } elseif (isset($previous['bestTimeMs'])) {
            $record['bestTimeMs'] = $previous['bestTimeMs'];
        }
        return $record;
    }
    private function victory(array &$s, array &$context, array $d, int $now): void
    {
        $level = $this->count($d['levelId'] ?? null, 'levelId');
        $run = $this->count($d['runId'] ?? null, 'runId');
        $active = $context['run'] ?? null;
        if (!$active && $run === $s['issuedRun'] + 1) {
            $s['issuedRun'] = $run;
        }
        if (
            !$this->unlocked($s, $level) ||
            $run !== $s['issuedRun'] ||
            $run <= $s['settledRun'] ||
            ($active && ($active['runId'] !== $run || $active['mode'] === 'continuous'))
        ) {
            self::mismatch('victory');
        }
        if ($active && $active['levelId'] !== null && $active['levelId'] !== $level) {
            self::mismatch('victory.levelId');
        }
        // A matching replay already admitted at start can finish across a release.
        // Legacy victories without a level-specific start must qualify here.
        if (
            isset($s['records'][$level]) &&
            !($active['replay'] ?? false) &&
            !$this->canReplay($s)
        ) {
            self::mismatch('victory.replay');
        }
        $definition = $this->rules['levels'][$level];
        $targets = $this->victoryTargets($definition, $d);
        $oldChapter = $this->chapter($s['records']);
        $s['records'][$level] = $this->bestRecord($s['records'][$level] ?? [], $targets, $d);
        $score = $d['score'];
        $elapsed = $d['elapsedMs'] ?? null;
        $this->accrue($s, $context, $d['at'] ?? null, $now);
        $s['town']['completedRuns'] = min(
            JsonNumber::MAX_SAFE_INTEGER,
            $s['town']['completedRuns'] + 1,
        );
        foreach ($s['town']['projects'] as &$project) {
            $project['wins'] = min(
                $this->rules['maxConstructionRuns'],
                $project['required'],
                $project['wins'] + 1,
            );
        }
        unset($project);
        $this->advanceForge($s['town']);
        if (isset($d['moonstoneVersion'])) {
            if (!in_array($d['moonstoneVersion'], [1, 2], true)) {
                self::mismatch('victory.moonstoneVersion');
            }
            $this->advanceMoonstones($s['town'], $d['moonstoneVersion']);
        }
        $newChapter = $this->chapter($s['records']);
        if ($newChapter > $oldChapter) {
            $chapter = $this->rules['chapters'][$newChapter - 1];
            $gift = $chapter['gift'];
            if ($s['powers'][$gift['id']] >= $this->powerCapacity($s['town'])) {
                $this->addCoins($s, $chapter['overflowCoins']);
            } else {
                $this->grant($s, $gift);
            }
        }
        $scored = $targets['chestTarget'] > 0 && $score >= $targets['chestTarget'];
        $fast =
            $elapsed > 0 && $targets['speedTargetMs'] > 0 && $elapsed <= $targets['speedTargetMs'];
        $sources = array_values(
            array_filter([
                $scored ? 'score' : ($fast ? null : 'completion'),
                $fast ? 'speed' : null,
            ]),
        );
        if (!is_array($d['chests'] ?? null) || array_column($d['chests'], 'source') !== $sources) {
            self::mismatch('victory.chests');
        }
        // Receipts from before version 3 do not name their version; queued offline
        // victories keep the terms they were earned under.
        $terms = [
            'levelId' => $level,
            'economyVersion' => $d['economyVersion'] ?? 2,
            'era' => $s['town']['era'],
        ];
        if (!$this->knownChestTerms($terms) || $terms['economyVersion'] < 2) {
            self::mismatch('victory.economyVersion');
        }
        if ($terms['economyVersion'] < 3) {
            unset($terms['era']);
        }
        foreach ($d['chests'] as $claim) {
            if ($this->carrying) {
                $claim['rewardId'] = $this->carriedRoll($s, $claim['rewardId'] ?? '');
            }
            $reward = $this->chestReward($claim['rewardId'] ?? '', $terms);
            if (!$reward || in_array($reward['id'], ['coins-small', 'coins-big'], true)) {
                self::mismatch('victory.chests');
            }
            if ($s['chestsWithoutBuilderHammer'] < 9 && $reward['kind'] !== 'coins') {
                $reserved = count(
                    array_filter(
                        $s['pendingChests'],
                        fn($chest) => $chest['items'][0]['id'] === $reward['id'],
                    ),
                );
                $quantity =
                    $reward['kind'] === 'builder-hammer'
                        ? $s['builderHammers']
                        : $s['powers'][$reward['id']];
                $capacity =
                    $reward['kind'] === 'builder-hammer'
                        ? $this->rules['rewards']['hammerCapacity']
                        : $this->powerCapacity($s['town']);
                if ($quantity + $reserved >= $capacity) {
                    self::mismatch('victory.chests');
                }
            }
            if ($s['chestsWithoutBuilderHammer'] >= 9) {
                $reserved = count(
                    array_filter(
                        $s['pendingChests'],
                        fn($chest) => $chest['items'][0]['id'] === 'builder-hammer',
                    ),
                );
                $forced =
                    $s['builderHammers'] + $reserved < $this->rules['rewards']['hammerCapacity']
                        ? 'builder-hammer'
                        : 'coins';
                if ($reward['id'] !== $forced) {
                    self::mismatch('victory.chests');
                }
            }
            $s['chestsWithoutBuilderHammer'] =
                $reward['kind'] === 'builder-hammer'
                    ? 0
                    : min(9, $s['chestsWithoutBuilderHammer'] + 1);
            if ($d['chooseRewards'] ?? false) {
                $s['pendingChests'][] = [
                    'id' => $run . '-' . $claim['source'],
                    'runId' => $run,
                    ...$terms,
                    'source' => $claim['source'],
                    'items' => [$reward],
                ];
            } else {
                $this->grant($s, $reward);
            }
        }
        $this->addCoins($s, $this->payout($d, $level));
        $s['settledRun'] = $run;
        unset($context['run']);
        $this->stock($s, $d['shopStock'] ?? null, $d['shopVisit'] ?? null, true);
        $this->creditVictory($context, $level, $d);
    }
    /**
     * Town Honours for a replayed victory: the level's authored mine elements, plus the
     * receipt's gem and fusion claim when it is plausible. Like scores, the claim is a
     * client measurement, bounded by known keys, safe counts and the receipt's jewels;
     * an implausible or missing claim credits nothing and never rejects the save.
     */
    private function creditVictory(array &$context, int $level, array $d): void
    {
        $counts = $context['honours'];
        foreach ($this->rules['levels'][$level]['honourElements'] ?? [] as $element => $count) {
            $counts = Honours::credit($counts, 'mine', $count, (string) $element);
        }
        $claim = $d['honours'] ?? null;
        $plausible = is_array($claim);
        foreach (['gems', 'fusions'] as $counter) {
            $map = $claim[$counter] ?? [];
            $known = $this->rules['honours'][$counter] ?? [];
            $plausible =
                $plausible &&
                is_array($map) &&
                !array_filter(
                    $map,
                    fn($count, $key) => !in_array($key, $known, true) || !self::integer($count),
                    ARRAY_FILTER_USE_BOTH,
                ) &&
                array_sum($map) <= ($d['jewels'] ?? 0);
        }
        if ($plausible) {
            foreach (['gems', 'fusions'] as $counter) {
                foreach ($claim[$counter] ?? [] as $key => $count) {
                    $counts = Honours::credit($counts, $counter, $count, (string) $key);
                }
            }
        }
        $context['honours'] = $counts;
    }
    /**
     * Versioned cumulative continuous claims. Legacy receipts omit honours and
     * keep their coin semantics. New claims are bounded by known keys, the total
     * jewels and authored element counts; only growth since the prior claim counts.
     * Baseline enrollment remembers the claim without crediting an uploaded history twice.
     */
    private function creditContinuous(
        array &$context,
        int $level,
        array $d,
        bool $credit = true,
    ): void {
        $claim = $d['honours'] ?? null;
        $previous = $context['run']['honours'] ?? [];
        $jewels = $this->count($d['jewels'] ?? null, 'continuous.jewels');
        if (
            !is_array($claim) ||
            ($claim['version'] ?? null) !== 1 ||
            $jewels < ($context['run']['honourJewels'] ?? 0) ||
            array_diff(array_keys($claim), ['version', 'gems', 'fusions', 'mine'])
        ) {
            self::mismatch('continuous.honours');
        }
        $counts = Honours::counts($context['honours'] ?? null);
        foreach (['gems', 'fusions', 'mine'] as $counter) {
            $map = $claim[$counter] ?? null;
            $known =
                $counter === 'mine'
                    ? array_keys($this->rules['levels'][$level]['honourElements'] ?? [])
                    : $this->rules['honours'][$counter];
            if (!is_array($map)) {
                self::mismatch('continuous.honours.' . $counter);
            }
            foreach ($previous[$counter] ?? [] as $key => $count) {
                if (($map[$key] ?? 0) < $count) {
                    self::mismatch('continuous.honours.regression');
                }
            }
            foreach ($map as $key => $count) {
                if (
                    !in_array($key, $known, true) ||
                    !self::integer($count) ||
                    ($counter === 'mine' &&
                        $count > $this->rules['levels'][$level]['honourElements'][$key])
                ) {
                    self::mismatch('continuous.honours.' . $counter);
                }
                if ($credit) {
                    $delta = $count - ($previous[$counter][$key] ?? 0);
                    $counts = Honours::credit($counts, $counter, $delta, (string) $key);
                    if ($counter === 'gems') {
                        $counts = Honours::credit($counts, 'continuousGems', $delta);
                    }
                }
            }
            // A blast can break an obstacle on a gemless tile, so mine is bounded per element.
            if ($counter !== 'mine' && array_sum($map) > $jewels) {
                self::mismatch('continuous.honours.' . $counter);
            }
        }
        if ($credit) {
            if (array_sum($claim['gems']) > 0) {
                $counts['continuousLevels']['level-' . $level] = 1;
            }
            $counts['continuousBest'] = max(
                $counts['continuousBest'],
                $this->count($d['score'] ?? null, 'continuous.score'),
            );
            $context['honours'] = $counts;
        }
        $context['run']['honours'] = $claim;
        $context['run']['honourJewels'] = $jewels;
    }

    private function clock(mixed $at, array $context, int $now): int
    {
        if (!self::integer($at)) {
            self::mismatch('at');
        }
        // Server time is always allowed: a negative offset stored by an older baseline
        // would otherwise reject a corrected clock or another device indefinitely.
        if ($at > $now + max(0, $context['clockOffset'] ?? 0) + self::CLOCK_SKEW_MS) {
            throw new ApiError(
                422,
                'The device clock is ahead of this cloud checkpoint. Your local progress and the last cloud save are safe. Check the clock before retrying.',
                ['code' => 'save_clock_mismatch'],
            );
        }
        return $at;
    }
    private function accrue(array &$s, array &$context, mixed $at, int $now): void
    {
        $at = $this->clock($at, $context, $now);
        $town = &$s['town'];
        $income = &$town['income'];
        if ($income['at'] !== null && $at <= $income['at']) {
            return;
        }
        $e = $this->rules['economy'];
        $rate = $this->incomeRate($town);
        $elapsed =
            $income['at'] === null
                ? 0
                : min($at - $income['at'], $e['incomeHoursCap'] * $e['hourMs']);
        $credit = $elapsed * $rate + $income['remainder'];
        $capacity = $rate * $e['incomeHoursCap'];
        $earned = max(0, min(floor($credit / $e['hourMs']), $capacity - $income['stored']));
        $income = [
            'at' => $at,
            'stored' => (int) ($income['stored'] + $earned),
            'remainder' =>
                $income['stored'] + $earned >= $capacity ? 0 : (int) fmod($credit, $e['hourMs']),
        ];
    }
    /** A save from an older progression version still holds this building's longer levels. */
    private function keepsLegacyLevels(string $id, mixed $version): bool
    {
        $since = $this->rules['buildings'][$id]['shortSince'] ?? 0;
        return $since > 0 && (is_int($version) ? $version : 0) < $since;
    }
    private function service(array $town, string $id): int
    {
        return $this->rules['buildings'][$id]['serviceLevels'][$town['buildings'][$id] ?? 0] ?? 0;
    }
    /**
     * Mirrors townNeeds() in src/game/town/TownNeeds.js from the exported needs terms.
     *
     * @return array{population: int, happiness: int}
     */
    private function populationStats(array $town): array
    {
        $supply = ['water' => 0, 'food' => 0, 'housing' => 0, 'visitors' => 0, 'comfort' => 0];
        foreach ($this->rules['needs']['terms'] as $term) {
            foreach ($term['ids'] as $id) {
                $supply[$term['stat']] += $this->needValue($town, $term, $id);
            }
        }
        $rules = $this->rules['needs']['happiness'];
        $demand = $supply['housing'] + $supply['visitors'];
        $supplied = $demand ? min(1, $supply['water'] / $demand, $supply['food'] / $demand) : 0;
        $comfort = $demand
            ? min(1, $supply['comfort'] / ($demand * $rules['comfortPerPerson']))
            : 0;
        $happiness = (int) floor(
            $supplied * ($rules['needs'] + $rules['comfort'] * $comfort) + 0.5,
        );
        $resident = min($supply['housing'], $supply['water'], $supply['food']);
        $welcome = min(
            1,
            max(
                0,
                ($happiness - $rules['visitorsFrom']) /
                    ($rules['visitorsFull'] - $rules['visitorsFrom']),
            ),
        );
        $visitor = min(
            (int) floor($supply['visitors'] * $welcome),
            max(0, $supply['water'] - $resident),
            max(0, $supply['food'] - $resident),
        );
        return ['population' => $resident + $visitor, 'happiness' => $happiness];
    }
    private function needValue(array $town, array $term, string $id): int
    {
        $built = $town['buildings'][$id] ?? 0;
        if (isset($term['eraTiers'])) {
            if (!$built) {
                return 0;
            }
            $tier = min(2, max(0, ($town['buildingEraLevels'][$id] ?: 1) - 1));
            $era = $town['buildingEras'][$id] ?? null;
            return (int) ($this->rules['eras'][$era][$term['eraTiers']][$tier] ?? 0);
        }
        if (isset($term['table'])) {
            return (int) ($term['table'][$built] ?? 0);
        }
        $level = !empty($term['service']) ? $this->service($town, $id) : $built;
        return $term['per'] *
            min($term['max'] ?? PHP_INT_MAX, max(0, $level + ($term['offset'] ?? 0)));
    }
    private function incomeRate(array $town): int
    {
        $stats = $this->populationStats($town);
        $income = $this->rules['economy']['saloonIncome'];
        return (int) floor(
            ($income['rate'] *
                $this->service($town, 'saloon') *
                $stats['population'] *
                (100 + $income['happinessPercent'] * $stats['happiness']) *
                (1 + ($town['buildings']['diner'] ?? 0) * $income['dinerBonus'])) /
                100,
        );
    }
    /**
     * Hidden finds (the space-helmet animal, the wandering pair): one contract, defined in
     * src/data/hiddenFinds.js and exported as `economy.hiddenFinds`. A find `X` keeps the town
     * fields `XRun` and `XVisitAt`, journals `X-find` and `X-visitor`, and signs its visitor
     * receipts with its own ID, so the helmet's saves, journals and receipts stay as shipped.
     * @return array<string, array{debut: string, rewardHours: array<string, int|float>}>
     */
    public function hiddenFinds(): array
    {
        return $this->rules['economy']['hiddenFinds'] ?? [];
    }
    /** @return list<string> every find's saved town fields */
    private function hiddenFindFields(): array
    {
        $fields = [];
        foreach (array_keys($this->hiddenFinds()) as $id) {
            array_push($fields, $id . 'Run', $id . 'VisitAt');
        }
        return $fields;
    }
    /** @return list<string> */
    private function protectedTown(): array
    {
        return [...self::PROTECTED_TOWN, ...$this->hiddenFindFields()];
    }
    /** @return array{string, string}|null the find and `find` or `visitor` a journal kind names */
    private function hiddenFindCommand(string $kind): ?array
    {
        foreach (array_keys($this->hiddenFinds()) as $id) {
            foreach (['find', 'visitor'] as $role) {
                if ($kind === $id . '-' . $role) {
                    return [(string) $id, $role];
                }
            }
        }
        return null;
    }
    private function applyHiddenFind(
        array &$s,
        array &$context,
        string $kind,
        string $id,
        string $role,
        array $d,
        int $now,
    ): void {
        $this->clock($d['at'] ?? null, $context, $now);
        if ($role === 'find') {
            // Once per completed puzzle, the run that moved the find.
            $run = $this->count($d['run'] ?? null, 'run');
            if (
                !$this->hiddenFindOut($id, $s['town']['era']) ||
                $run !== $s['town']['completedRuns'] ||
                $run <= $s['town'][$id . 'Run']
            ) {
                self::mismatch($kind);
            }
            $this->addCoins($s, $this->hiddenFindReward($id, $s['town'], 'owner'));
            $s['town'][$id . 'Run'] = $run;
            return;
        }
        // A find in another town: only the server's receipt for this town proves it.
        $found = $this->count($d['foundAt'] ?? null, 'foundAt');
        if (
            $found <= $s['town'][$id . 'VisitAt'] ||
            $this->townId === '' ||
            !hash_equals(self::hiddenFindReceipt($id, $this->townId, $found), $d['receipt'])
        ) {
            self::mismatch($kind);
        }
        $this->addCoins($s, $this->hiddenFindReward($id, $s['town'], 'visitor'));
        $s['town'][$id . 'VisitAt'] = $found;
    }
    /** Whether a town in this era has this hidden find out to be found. */
    public function hiddenFindOut(string $id, mixed $era): bool
    {
        $debut = $this->hiddenFinds()[$id]['debut'] ?? null;
        $index = is_string($era) ? $this->eraIndex($era) : -1;
        return is_string($debut) && $index >= 0 && $index >= $this->eraIndex($debut);
    }
    /** Whether a town in this era has a space-helmet wearer to find. */
    public function spaceHelmetOut(mixed $era): bool
    {
        return $this->hiddenFindOut('helmet', $era);
    }
    /** Mirrors hiddenFindReward(): the finder's share of an hour of saloon takings. */
    private function hiddenFindReward(string $id, array $town, string $finder): int
    {
        $hours = $this->hiddenFinds()[$id]['rewardHours'][$finder] ?? null;
        if (!JsonNumber::finite($hours)) {
            self::incompatible();
        }
        return (int) floor($this->incomeRate($town) * $hours);
    }
    /**
     * Proof that a player made a hidden find while visiting, for the town they visited as,
     * at a server time in Unix milliseconds. The owner poll hands it to that town. The
     * find's ID is part of the signed text, so one find's receipt never redeems another.
     */
    public static function hiddenFindReceipt(string $id, string $townId, int $foundAt): string
    {
        return hash_hmac(
            'sha256',
            'prospect-hollow:' . $id . '-find:v1:' . $townId . ':' . $foundAt,
            Env::appSecret(),
        );
    }
    /** The space helmet's receipt, as signed since its first release. */
    public static function helmetReceipt(string $townId, int $foundAt): string
    {
        return self::hiddenFindReceipt('helmet', $townId, $foundAt);
    }
    private function cooldown(array $town, string $id, int $at): bool
    {
        $last = $town['lastCollections'][$id] ?? null;
        return $last !== null && $at - $last < $this->rules['economy']['collectionCooldownMs'];
    }
    private function advanceForge(array &$town): void
    {
        if (
            !$town['buildings']['blacksmith'] ||
            ($this->cappedProduction && $town['forge']['charge'])
        ) {
            return;
        }
        $town['forge']['progress']++;
        $this->settleForge($town);
    }
    private function offer(array $town, string $id): ?array
    {
        $definition = $this->rules['buildings'][$id] ?? null;
        if (
            !$definition ||
            $this->eraIndex($definition['introducedEra']) > $this->eraIndex($town['era']) ||
            isset($town['projects'][$id])
        ) {
            return null;
        }
        $stage = $town['buildings'][$id];
        if (!$stage) {
            foreach ($definition['unlock'] as $unlock) {
                if (($town['buildings'][$unlock['id']] ?? 0) < $unlock['level']) {
                    return null;
                }
            }
        }
        $offers = $this->rules['eras'][$town['era']]['buildingOffers'][$id] ?? null;
        if (!$offers) {
            return null;
        }
        if (isset($offers['normal'][$stage])) {
            $offer = $offers['normal'][$stage];
        } else {
            if (
                $stage !== $definition['maxLevel'] ||
                $this->eraIndex($definition['introducedEra']) >= $this->eraIndex($town['era'])
            ) {
                return null;
            }
            $level =
                $town['buildingEras'][$id] === $town['era']
                    ? ($town['buildingEraLevels'][$id] ?:
                    1)
                    : 0;
            $offer = $offers['modernization'][$level] ?? null;
            if (!$offer) {
                return null;
            }
            $offer['type'] = 'modernization';
        }
        if (!empty($offer['requiresPower']) && !($town['buildings']['powerHouse'] ?? 0)) {
            return null;
        }
        if (!$town['projects'] && !array_filter($town['buildings'])) {
            $offer['cost'] = 0;
        }
        return $offer;
    }
    private function building(array &$s, array &$context, string $kind, array $d, int $now): void
    {
        $id = $d['buildingId'] ?? '';
        if (!isset($this->rules['buildings'][$id])) {
            self::mismatch('building', 'unknown_building', null, $id);
        }
        $this->accrue($s, $context, $d['at'] ?? null, $now);
        $town = &$s['town'];
        $finished = $this->finishedProjects($town);
        $moonLevel = $town['buildings'][$id] ?? 0;
        if ($kind === 'building-finish') {
            $project = $town['projects'][$id] ?? null;
            if (!$project) {
                self::mismatch('building-finish', 'project_missing');
            }
            if ($project['stage'] !== ($d['expectedStage'] ?? null)) {
                self::mismatch(
                    'building-finish',
                    'stage',
                    $project['stage'],
                    $d['expectedStage'] ?? null,
                );
            }
            $needed = min($this->rules['maxConstructionRuns'], $project['required']);
            if ($project['wins'] < $needed) {
                self::mismatch('building-finish', 'wins', $project['wins'], $needed);
            }
            if (($project['type'] ?? null) === 'modernization') {
                $town['buildingEras'][$id] = $project['targetEra'];
                $town['buildingEraLevels'][$id] = $project['eraLevel'] ?? 1;
            } else {
                $town['buildings'][$id] = $project['stage'];
                $town['buildingEras'][$id] = $project['targetEra'] ?? $town['era'];
                $town['buildingEraLevels'][$id] =
                    $town['era'] === $this->rules['eraOrder'][0] ? 0 : $project['stage'];
            }
            unset($town['projects'][$id]);
            $this->reinforce($s);
            $this->settleForge($town);
            $this->rewardMoonBuilding($town, $id, $moonLevel);
            $this->rewardProjects($s, $finished, $d);
            $this->stock($s, $d['shopStock'] ?? null, $d['shopVisit'] ?? null, false);
            return;
        }
        $offer = $this->offer($town, $id);
        if (!$offer) {
            self::mismatch($kind, 'no_offer');
        }
        if ($offer['stage'] !== ($d['expectedStage'] ?? null)) {
            self::mismatch($kind, 'stage', $offer['stage'], $d['expectedStage'] ?? null);
        }
        $modern = ($offer['type'] ?? null) === 'modernization';
        if ($kind === 'building-hammer') {
            if ($s['builderHammers'] < 1) {
                self::mismatch($kind, 'no_hammer', $s['builderHammers'], 1);
            }
            $s['builderHammers']--;
            $town['buildings'][$id] = $modern ? $town['buildings'][$id] : $offer['stage'] + 1;
            $town['buildingEras'][$id] = $town['era'];
            $town['buildingEraLevels'][$id] =
                $offer['eraLevel'] ??
                ($town['era'] === $this->rules['eraOrder'][0] ? 0 : $offer['stage'] + 1);
            $this->reinforce($s);
            $this->settleForge($town);
        } else {
            if ($town['coins'] < $offer['cost']) {
                self::mismatch($kind, 'coins', $town['coins'], $offer['cost']);
            }
            $town['coins'] -= $offer['cost'];
            if ($modern) {
                $town['projects'][$id] = [
                    'id' => $id,
                    'type' => 'modernization',
                    'stage' => $offer['stage'],
                    'fromEra' => $town['buildingEras'][$id],
                    'targetEra' => $town['era'],
                    'eraLevel' => $offer['eraLevel'],
                    'wins' => 0,
                    'required' => $offer['runs'],
                    'cost' => $offer['cost'],
                ];
            } elseif (!$offer['runs']) {
                $town['buildings'][$id] = $offer['stage'] + 1;
                $town['buildingEras'][$id] = $town['era'];
            } else {
                $town['projects'][$id] = [
                    'id' => $id,
                    'stage' => $offer['stage'] + 1,
                    'wins' => 0,
                    'required' => $offer['runs'],
                ];
            }
        }
        $this->rewardMoonBuilding($town, $id, $moonLevel);
        $this->rewardProjects($s, $finished, $d);
        $this->stock($s, $d['shopStock'] ?? null, $d['shopVisit'] ?? null, false);
    }
    private function moonBuildingCredit(array $town): int
    {
        $credit = 0;
        foreach ($this->rules['economy']['moonstones']['buildings'] as $id) {
            $level = $town['buildings'][$id] ?? 0;
            if (self::integer($level, 0, $this->rules['buildings'][$id]['maxLevel'])) {
                $credit += $level;
            }
        }
        return $credit;
    }
    private function earnMoonstones(array &$town, int $amount): void
    {
        $amount = min($amount, JsonNumber::MAX_SAFE_INTEGER - $town['moonstonesEarned']);
        $town['moonstones'] += $amount;
        $town['moonstonesEarned'] += $amount;
    }
    private function rewardMoonBuilding(array &$town, string $id, int $before): void
    {
        if (in_array($id, $this->rules['economy']['moonstones']['buildings'], true)) {
            $this->earnMoonstones($town, max(0, $town['buildings'][$id] - $before));
        }
    }
    private function migrateMoonstoneStock(array &$town): void
    {
        if ($town['moonstoneVersion'] === 1) {
            $town['moonstoneVersion'] = 2;
            $town['moonstoneProduction'] = [
                'progress' => $town['moonstoneProduction']['progress'],
                'stored' => $town['moonstoneProduction']['charge'],
            ];
        }
    }
    private function advanceMoonstones(array &$town, int $version): void
    {
        if ($version === 2) {
            $this->migrateMoonstoneStock($town);
        } elseif ($town['moonstoneVersion'] !== 1) {
            self::mismatch('victory.moonstoneVersion');
        }
        $level = $town['buildings']['moonstoneWorkshop'] ?? 0;
        $key = $version === 2 ? 'stored' : 'charge';
        if (
            !$level ||
            ($version === 1 && $town['moonstoneProduction']['charge']) ||
            $this->moonstonesFull($town, $version)
        ) {
            return;
        }
        $town['moonstoneProduction']['progress']++;
        if (
            $town['moonstoneProduction']['progress'] >=
            $this->rules['economy']['moonstones']['runs']
        ) {
            $town['moonstoneProduction']['progress'] = 0;
            $town['moonstoneProduction'][$key] += $level;
            if ($this->cappedProduction && $version === 2) {
                $town['moonstoneProduction'][$key] = min(
                    $level * self::CAPPED_STORAGE_BATCHES,
                    $town['moonstoneProduction'][$key],
                );
            }
        }
    }
    /** Whether a capped receipt finds the version-2 workshop store full. */
    private function moonstonesFull(array $town, int $version): bool
    {
        return $this->cappedProduction &&
            $version === 2 &&
            $town['moonstoneProduction']['stored'] >=
                ($town['buildings']['moonstoneWorkshop'] ?? 0) * self::CAPPED_STORAGE_BATCHES;
    }
    private function settleForge(array &$town): void
    {
        if (!$town['buildings']['blacksmith']) {
            return;
        }
        $runs = $this->rules['economy']['forgeRuns'][$this->service($town, 'blacksmith') - 1] ?? 6;
        if ($this->cappedProduction) {
            if (!$town['forge']['charge'] && $town['forge']['progress'] >= $runs) {
                $town['forge'] = ['progress' => 0, 'charge' => 1];
            }
            return;
        }
        $batches = intdiv($town['forge']['progress'], $runs);
        $town['forge']['progress'] %= $runs;
        $town['forge']['charge'] += $batches;
    }
    private function stock(array &$s, mixed $stock, mixed $visit, bool $refresh): void
    {
        if (!$s['town']['buildings']['shop']) {
            return;
        }
        $slots = $this->rules['shop']['slotsByStage'][$s['town']['buildings']['shop']];
        $changes = $refresh || count($s['shopStock']) < $slots;
        if (!$changes) {
            return;
        }
        if (!is_array($stock) || count($stock) !== $slots || $visit !== $s['shopVisit'] + 1) {
            self::mismatch('shopStock');
        }
        $ids = [];
        foreach ($stock as $entry) {
            if (
                !is_array($entry) ||
                !in_array($entry['id'] ?? null, $this->rules['powers'], true) ||
                isset($ids[$entry['id']]) ||
                !is_bool($entry['sold'] ?? null)
            ) {
                self::mismatch('shopStock');
            }
            $ids[$entry['id']] = true;
        }
        if (!$refresh) {
            foreach ($s['shopStock'] as $entry) {
                $index = array_search($entry['id'], array_column($stock, 'id'), true);
                if ($index === false || $stock[$index]['sold'] !== $entry['sold']) {
                    self::mismatch('shopStock');
                }
            }
            foreach ($stock as $entry) {
                if (
                    !in_array($entry['id'], array_column($s['shopStock'], 'id'), true) &&
                    $entry['sold']
                ) {
                    self::mismatch('shopStock');
                }
            }
        }
        if ($refresh && array_filter($stock, fn($entry) => $entry['sold'])) {
            self::mismatch('shopStock');
        }
        $s['shopStock'] = $stock;
        $s['shopVisit'] = $visit;
    }
    /** @return array{sheriff: int, bank: int, fireStation: int} */
    private function defenses(array $town): array
    {
        return [
            'sheriff' => $this->service($town, 'sheriff'),
            'bank' => $this->service($town, 'bank'),
            'fireStation' => $town['buildings']['fireStation'] ?? 0,
        ];
    }
    /** @param array<string, int> $levels defense service levels, as raid receipts keep them */
    private function protection(array $levels, int $riders, string $kind): float
    {
        if (in_array($kind, ['workshop-fire', 'storm-cleanup'], true)) {
            return $this->rules['economy']['fireProtectionByLevel'][
                min(3, max(0, $levels['fireStation'] ?? 0))
            ];
        }
        // Each sheriff or bank service level covers two riders; receipts keep these levels.
        return (min($riders, ($levels['sheriff'] ?? 0) * 2) +
            min($riders, ($levels['bank'] ?? 0) * 2)) /
            ($riders * 2);
    }
    private function encounter(array &$s, array &$context, array $d, int $now): void
    {
        $this->accrue($s, $context, $d['at'] ?? null, $now);
        $town = &$s['town'];
        $prior = $town['events'][$this->incidentId()] ?? null;
        $built = $town['buildings'];
        $kind = $this->rules['eras'][$town['era']]['incident'];
        $event = $d['event'] ?? null;
        $next = $d['nextRaidRun'] ?? null;
        $population = $this->populationStats($town)['population'];
        $raid = $this->rules['economy']['raid'];
        // An era with an incident gate waits until one of those plots is built.
        $gate = $this->rules['eras'][$town['era']]['incidentGate'];
        $ready =
            $population > 0 &&
            self::integer($town['nextRaidRun']) &&
            $town['completedRuns'] >= $town['nextRaidRun'] &&
            (!$prior || $prior['seen']) &&
            ($gate === null || array_filter($gate, fn($id) => ($built[$id] ?? 0) > 0));
        if ($ready) {
            $development = array_sum($built);
            $riders = $raid['smallestGang'];
            foreach ($raid['gangSizes'] as $step) {
                if ($development >= $step['development']) {
                    $riders = $step['riders'];
                    break;
                }
            }
            $protection = $this->protection($this->defenses($town), $riders, $kind);
            $loss =
                $protection === 1.0
                    ? 0
                    : min(
                        $raid['lossCap'],
                        ceil($raid['lossPerRider'] * $riders * (1 - $protection)),
                        floor($town['coins'] / $raid['coinShare']),
                        max(0, $town['coins'] - $raid['keepCoins']),
                    );
            $expected = [
                'id' => ($prior['id'] ?? 0) + 1,
                'atRun' => $town['completedRuns'],
                'gangSize' => $riders,
                'sheriffLevel' => $this->service($town, 'sheriff'),
                'bankLevel' => $this->service($town, 'bank'),
                'outcome' => $protection === 1.0 ? 'protected' : ($loss ? 'stolen' : 'harmless'),
                'loss' => (int) $loss,
                'seen' => false,
            ];
            if ($kind !== 'bandits') {
                $expected['kind'] = $kind;
                $expected['fireStationLevel'] = $built['fireStation'];
            }
            $target = null;
            foreach ($this->rules['economy']['incidentTargets'][$kind] as $id) {
                if ($built[$id]) {
                    $target = $id;
                    break;
                }
            }
            $expected['targets'] = [
                ...$kind === 'bandits' ? ['mine'] : [],
                ...$target ? [$target] : [],
            ];
            if (!self::same($event, $expected)) {
                self::mismatch('raid-encounter');
            }
            $town['events'][$this->incidentId()] = $expected;
            $town['coins'] -= (int) $loss;
            $town['nextRaidRun'] = null;
        } elseif ($event !== null && !self::same($event, $prior)) {
            self::mismatch('raid-encounter');
        }
        if ($town['nextRaidRun'] === null && $population > 0) {
            [$min, $max] = $this->rules['economy']['raidIntervalByEra'][$town['era']];
            if (
                !self::integer(
                    $next,
                    min(JsonNumber::MAX_SAFE_INTEGER, $town['completedRuns'] + $min),
                    min(JsonNumber::MAX_SAFE_INTEGER, $town['completedRuns'] + $max),
                )
            ) {
                self::mismatch('nextRaidRun');
            }
            $town['nextRaidRun'] = $next;
        } elseif ($next !== $town['nextRaidRun']) {
            self::mismatch('nextRaidRun');
        }
    }
    private function reinforce(array &$s): void
    {
        $town = &$s['town'];
        if (!isset($town['events'][$this->incidentId()])) {
            return;
        }
        $event = &$town['events'][$this->incidentId()];
        if ($event['seen']) {
            return;
        }
        $kind = $event['kind'] ?? 'bandits';
        if (in_array($kind, ['workshop-fire', 'storm-cleanup'], true)) {
            $level = max($event['fireStationLevel'] ?? 0, $town['buildings']['fireStation']);
            if ($level === ($event['fireStationLevel'] ?? null)) {
                return;
            }
            $event['fireStationLevel'] = $level;
            $defenses = ['fireStation' => $level];
        } else {
            $sheriff = max($event['sheriffLevel'], $this->service($town, 'sheriff'));
            $bank = max($event['bankLevel'] ?? 0, $this->service($town, 'bank'));
            if ($sheriff === $event['sheriffLevel'] && $bank === ($event['bankLevel'] ?? 0)) {
                return;
            }
            $event['sheriffLevel'] = $sheriff;
            $event['bankLevel'] = $bank;
            $defenses = ['sheriff' => $sheriff, 'bank' => $bank];
        }
        // The shared calculation returns a float: PHP divides evenly divisible integers
        // to int 1, and full cover must still equal 1.0 for a 'protected' outcome.
        $protection = $this->protection($defenses, $event['gangSize'], $kind);
        $remaining = ceil(
            $this->rules['economy']['raid']['lossPerRider'] *
                $event['gangSize'] *
                (1 - $protection),
        );
        $loss = min(
            $event['loss'],
            !empty($event['bellRung']) ? floor($remaining / 2) : $remaining,
        );
        $this->addCoins($s, $event['loss'] - $loss);
        $event['loss'] = (int) $loss;
        $event['outcome'] = $protection === 1.0 ? 'protected' : ($loss ? 'stolen' : 'harmless');
    }
    private function advanceEra(array &$s, array $d): void
    {
        $town = &$s['town'];
        $index = $this->eraIndex($town['era']);
        $next = $this->rules['eraOrder'][$index + 1] ?? null;
        // Watching the era cinematic is not journaled, so a replayed checkpoint may
        // still show the last transition pending; the game itself waits for it.
        if (
            ($d['expectedEra'] ?? null) !== $town['era'] ||
            !$next ||
            !$this->rules['eras'][$next]['enabled'] ||
            (!empty($town['events'][$this->incidentId()]) &&
                !$town['events'][$this->incidentId()]['seen']) ||
            !$this->eraComplete($town)
        ) {
            self::mismatch('era-advance');
        }
        $town['era'] = $next;
    }
    /**
     * Every required plot of the town's current era is fully built and modernized, as
     * isEraComplete() in TownEras.js. Also reads a saved, unnormalized town (honours).
     */
    public function eraComplete(array $town): bool
    {
        if (
            !is_string($town['era'] ?? null) ||
            !is_array($this->rules['eraOrder'] ?? null) ||
            !is_array($this->rules['buildings'] ?? null)
        ) {
            return false;
        }
        $index = $this->eraIndex($town['era']);
        if ($index < 0) {
            return false;
        }
        foreach ($this->rules['buildings'] as $id => $definition) {
            if (
                !$definition['requiredForEraCompletion'] ||
                $this->eraIndex($definition['introducedEra']) > $index
            ) {
                continue;
            }
            // Normalized replay state is already clamped; older saves keep legacy levels.
            $level = $town['buildings'][$id] ?? 0;
            $level = is_int($level) ? min($definition['maxLevel'], $level) : 0;
            $eraLevel = $this->eraLevel($town, $id);
            if (
                $level !== $definition['maxLevel'] ||
                isset($town['projects'][$id]) ||
                ($index > 0 && $eraLevel !== $this->rules['eraBuildingLevels'])
            ) {
                return false;
            }
        }
        return true;
    }
    /** A building's level within the town's era, as eraBuildingLevel() in TownEras.js. */
    private function eraLevel(array $town, string $id): int
    {
        $definition = $this->rules['buildings'][$id];
        $level = $town['buildings'][$id] ?? 0;
        $level = is_int($level) ? min($definition['maxLevel'], $level) : 0;
        if (
            $town['era'] === $this->rules['eraOrder'][0] ||
            $definition['introducedEra'] === $town['era']
        ) {
            return $level;
        }
        // An era with a `modernizes` list leaves every other building finished.
        $modernizes = $this->rules['eras'][$town['era']]['modernizes'] ?? null;
        if (is_array($modernizes) && !in_array($id, $modernizes, true)) {
            return $this->rules['eraBuildingLevels'];
        }
        return ($town['buildingEras'][$id] ?? null) === $town['era']
            ? ($town['buildingEraLevels'][$id] ?? 0 ?:
                1)
            : 0;
    }
    /**
     * Rewarded starter projects this town's era has finished, as finishedRewardProjects()
     * in TownProjects.js.
     *
     * @return list<string>
     */
    private function finishedProjects(array $town): array
    {
        $finished = [];
        foreach ($this->rules['rewards']['townProjects'] ?? [] as $project) {
            if ($project['era'] !== $town['era']) {
                continue;
            }
            foreach ($project['buildings'] as $id) {
                if ($this->eraLevel($town, $id) < $this->rules['rewards']['projectStages']) {
                    continue 2;
                }
            }
            $finished[] = $project['id'];
        }
        return $finished;
    }
    /**
     * A building action that finishes a starter project grants its builder hammers, past
     * the chest limit. Receipts from clients before the reward carry no flag and get none.
     *
     * @param list<string> $before
     */
    private function rewardProjects(array &$s, array $before, array $d): void
    {
        if (($d['projectRewards'] ?? null) !== 1) {
            return;
        }
        $after = $this->finishedProjects($s['town']);
        foreach ($this->rules['rewards']['townProjects'] ?? [] as $project) {
            if (
                in_array($project['id'], $after, true) &&
                !in_array($project['id'], $before, true)
            ) {
                $s['builderHammers'] = (int) min(
                    JsonNumber::MAX_SAFE_INTEGER,
                    $s['builderHammers'] + $project['hammers'],
                );
            }
        }
    }
    /**
     * Town Honours era progress, as eraStep() in honours.js: two steps per era, the
     * second once it is complete. Zero for a town without a known era.
     */
    public function eraStep(array $town): int
    {
        $index =
            is_string($town['era'] ?? null) && is_array($this->rules['eraOrder'] ?? null)
                ? $this->eraIndex($town['era'])
                : -1;
        return $index < 0 ? 0 : $index * 2 + (int) $this->eraComplete($town);
    }
    /** The level's current star score target, or null without a usable one. */
    public function starScoreTarget(int $level): int|float|null
    {
        $target = $this->rules['levels'][$level]['starScoreTarget'] ?? null;
        return JsonNumber::finite($target) && $target > 0 ? $target : null;
    }
}
