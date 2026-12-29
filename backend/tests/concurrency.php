<?php
require __DIR__ . '/support.php';
use Doctrine\DBAL\{Configuration, Driver};
use Doctrine\DBAL\Driver\Middleware\{AbstractConnectionMiddleware, AbstractDriverMiddleware};

// Calls `$pause` right before a statement starting with `$sql`, as a request that stalls
// there would.
final class Before implements Driver\Middleware
{
    public function __construct(public string $sql, public Closure $pause) {}
    public function wrap(Driver $driver): Driver
    {
        return new class ($driver, $this) extends AbstractDriverMiddleware {
            public function __construct(Driver $driver, private Before $before)
            {
                parent::__construct($driver);
            }
            public function connect(array $params): Driver\Connection
            {
                return new class (parent::connect($params), $this->before) extends
                    AbstractConnectionMiddleware
                {
                    public function __construct(
                        Driver\Connection $connection,
                        private Before $before,
                    ) {
                        parent::__construct($connection);
                    }
                    public function prepare(string $sql): Driver\Statement
                    {
                        if (str_starts_with($sql, $this->before->sql)) {
                            ($this->before->pause)();
                        }
                        return parent::prepare($sql);
                    }
                };
            }
        };
    }
}
if (!function_exists('pcntl_fork')) {
    throw new RuntimeException('pcntl is required');
}
try {
    $a = account();
    status(200, callApi('POST', 'towns', townBody('First Town'), $a), 'first');
    status(200, callApi('POST', 'towns', townBody('Second Town'), $a), 'second');
    // Close inherited connections; each fork opens its own connection and controller.
    $db->get()->close();
    $children = [];
    foreach (['Third Town', 'Fourth Town'] as $name) {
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
            $result = callApi('POST', 'towns', townBody($name), $a);
            exit($result['status'] === 200 ? 0 : ($result['status'] === 409 ? 10 : 20));
        }
        $children[] = $pid;
    }
    $codes = [];
    foreach ($children as $pid) {
        pcntl_waitpid($pid, $exit);
        $codes[] = pcntl_wexitstatus($exit);
    }
    sort($codes);
    check($codes === [0, 10], 'concurrent attachments enforce three slots');
    $towns = status(200, callApi('GET', 'account', null, $a), 'list')['towns'];
    $id = $towns[0]['townId'];
    $db->get()->close();
    $children = [];
    foreach ([11, 12] as $coins) {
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
            $result = callApi(
                'PUT',
                'towns/' . $id,
                ['baseRevision' => 1, 'uploadId' => uuid(), 'profile' => profile($coins)],
                $a,
            );
            exit($result['status'] === 200 ? 0 : ($result['status'] === 409 ? 10 : 20));
        }
        $children[] = $pid;
    }
    $codes = [];
    foreach ($children as $pid) {
        pcntl_waitpid($pid, $exit);
        $codes[] = pcntl_wexitstatus($exit);
    }
    sort($codes);
    check($codes === [0, 10], 'concurrent save compare-and-swap');
    // Two tabs saving distinct town UUIDs must both succeed for the same account.
    $db->get()->close();
    $children = [];
    foreach (array_slice($towns, 1, 2) as $index => $town) {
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
            $result = callApi(
                'PUT',
                'towns/' . $town['townId'],
                ['baseRevision' => 1, 'uploadId' => uuid(), 'profile' => profile(100 + $index)],
                $a,
            );
            exit($result['status'] === 200 ? 0 : 20);
        }
        $children[] = $pid;
    }
    foreach ($children as $pid) {
        pcntl_waitpid($pid, $exit);
        check(pcntl_wexitstatus($exit) === 0, 'different-town concurrent save succeeds');
    }
    foreach (array_slice($towns, 1, 2) as $index => $town) {
        $saved = status(
            200,
            callApi('GET', 'towns/' . $town['townId'], null, $a),
            'read isolated town',
        );
        check(
            $saved['profile']['town']['coins'] === 100 + $index && $saved['revision'] === 2,
            'UUID selects the correct independent save',
        );
    }
    // Two visitors tapping one shared saloon at the same moment: the row lock lets exactly one collect.
    $bar = $towns[1];
    $saloon = profile(40);
    $saloon->town->buildings->saloon = 1;
    status(
        200,
        callApi(
            'PUT',
            'towns/' . $bar['townId'],
            ['baseRevision' => 2, 'uploadId' => uuid(), 'profile' => $saloon],
            $a,
        ),
        'build saloon',
    );
    $shared = status(
        200,
        callApi(
            'PATCH',
            'towns/' . $bar['townId'] . '/settings',
            ['baseRevision' => 3, 'name' => $bar['name'], 'isPublic' => true],
            $a,
        ),
        'share saloon',
    )['publicId'];
    $db->get()->close();
    $children = [];
    foreach ([1, 2] as $visitor) {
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
            $result = callApi('POST', 'villages/' . $shared . '/saloon', (object) []);
            exit(
                $result['status'] === 200
                    ? 0
                    : ($result['status'] === 409 &&
                    ($result['data']['code'] ?? '') === 'saloon_resting'
                        ? 10
                        : 20)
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
    check($codes === [0, 10], 'concurrent saloon taps collect once');
    check(
        (int) $db
            ->get()
            ->fetchOne('SELECT COUNT(*) FROM saloon_collections WHERE town_id=?', [
                $bar['townId'],
            ]) === 1,
        'one saloon collection recorded',
    );
    // The journal and resource calculator share the same revision transaction: two
    // devices purchasing the same offer cannot both charge or grant it.
    $trackedOwner = account();
    $rules = json_decode(file_get_contents(dirname(__DIR__) . '/content/save-rules.json'));
    $trackedProfile = $rules->defaultProfile;
    $trackedProfile->town->coins = 200;
    $trackedProfile->town->buildings->shop = 1;
    $trackedProfile->shopVisit = 1;
    $trackedProfile->shopStock = [(object) ['id' => 'clear-row', 'sold' => false]];
    $trackedProfile->integrity = (object) [
        'version' => 1,
        'epoch' => uuid(),
        'baseSequence' => 0,
        'clientAt' => time() * 1000,
        'actions' => [],
    ];
    $trackedBody = townBody('Concurrent Journal');
    $trackedBody['profile'] = $trackedProfile;
    $trackedTown = status(
        200,
        callApi('POST', 'towns', $trackedBody, $trackedOwner),
        'attach tracked concurrent town',
    );
    $purchaseProfile = json_decode(json_encode($trackedProfile));
    $purchaseProfile->town->coins = 140;
    $purchaseProfile->powers[0]->quantity = 1;
    $purchaseProfile->shopStock[0]->sold = true;
    $purchaseProfile->integrity->checkpoint = $trackedTown['integrity']['checkpoint'];
    $purchaseProfile->integrity->actions = [
        (object) [
            'sequence' => 1,
            'id' => uuid(),
            'kind' => 'shop-buy',
            'data' => (object) ['itemId' => 'clear-row', 'visit' => 1],
        ],
    ];
    $uploads = [];
    $db->get()->close();
    $children = [];
    foreach ([1, 2] as $device) {
        $upload = ['baseRevision' => 1, 'uploadId' => uuid(), 'profile' => $purchaseProfile];
        $uploads[$upload['uploadId']] = $upload;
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
            $result = callApi('PUT', 'towns/' . $trackedTown['townId'], $upload, $trackedOwner);
            exit($result['status'] === 200 ? 0 : ($result['status'] === 409 ? 10 : 20));
        }
        $children[] = $pid;
    }
    $codes = [];
    foreach ($children as $pid) {
        pcntl_waitpid($pid, $exit);
        $codes[] = pcntl_wexitstatus($exit);
    }
    sort($codes);
    check($codes === [0, 10], 'concurrent tracked purchase accepts one revision');
    $result = status(
        200,
        callApi('GET', 'towns/' . $trackedTown['townId'], null, $trackedOwner),
        'tracked result',
    );
    check(
        $result['revision'] === 2 &&
            $result['integrity']['ackSequence'] === 1 &&
            $result['profile']['town']['coins'] === 140 &&
            $result['profile']['powers'][0]['quantity'] === 1,
        'tracked offer is charged and granted once',
    );
    $winner = $db
        ->get()
        ->fetchOne('SELECT upload_id FROM towns WHERE id=?', [$trackedTown['townId']]);
    check(
        status(
            200,
            callApi('PUT', 'towns/' . $trackedTown['townId'], $uploads[$winner], $trackedOwner),
            'retry concurrent winner',
        ) === $result,
        'winning receipt retries without a second charge or grant',
    );
    // A visitor chooses private visits while a visit of theirs is being created: the visit
    // must end up hidden, also for a player who never saved a public profile.
    foreach (['Juniper', ''] as $publicName) {
        $visitor = account();
        status(200, callApi('POST', 'towns', townBody('Cedar Fork'), $visitor), 'visitor home');
        if ($publicName !== '') {
            status(
                200,
                callApi('PATCH', 'account/profile', ['displayName' => $publicName], $visitor),
                'public name',
            );
        }
        $db->get()->close();
        [$reached, $reach] = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, 0);
        $pid = pcntl_fork();
        if ($pid === 0) {
            // Holds its open visit until the choice is saved, or shows that it waits.
            $stall = function () use ($reach) {
                fwrite($reach, '.');
                stream_set_timeout($reach, 3);
                fread($reach, 1);
            };
            $database = new App\Database(
                (new Configuration())->setMiddlewares([
                    new Before('INSERT INTO visitor_visits', $stall),
                ]),
            );
            $auth2 = new App\Auth($database);
            $pub = new App\PublicTown($database, $auth2);
            $api = new App\ApiController(
                $auth2,
                new App\SaveService($database, $auth2, $pub),
                $pub,
                $database,
            );
            $result = callApi(
                'POST',
                "villages/$shared/presence",
                ['token' => bin2hex(random_bytes(32)), 'sequence' => 1],
                $visitor,
            );
            exit($result['status'] === 200 ? 0 : 20);
        }
        fclose($reach);
        check(fread($reached, 1) === '.', 'the visit is being created');
        status(
            200,
            callApi(
                'PATCH',
                'account/profile',
                ['displayName' => $publicName, 'anonymousVisits' => true],
                $visitor,
            ),
            'private choice',
        );
        // The visit has finished already when the choice had to wait for it.
        @fwrite($reached, '.');
        pcntl_waitpid($pid, $exit);
        check(pcntl_wexitstatus($exit) === 0, 'the visit is created');
        $visits = $db
            ->get()
            ->fetchAllAssociative('SELECT name,town_name FROM visitor_visits WHERE visitor_key=?', [
                $auth->visitorKey($visitor['id']),
            ]);
        check(
            $visits === [['name' => '', 'town_name' => null]],
            'a visit created during the private choice is hidden: ' . json_encode($visits),
        );
    }
    // Signing out everywhere while a visit waits for the player ends that visit. Leaving
    // needs no session, so it never waits for the player.
    $leaver = account();
    $tab = bin2hex(random_bytes(32));
    $locks = 0;
    $signOut = function () use ($db, $leaver, &$locks) {
        $locks++;
        $db->get()->delete('sessions', ['player_id' => $leaver['id']]);
    };
    $visit = function (string $method, int $sequence) use (
        $signOut,
        $shared,
        $leaver,
        &$tab,
    ): array {
        global $api;
        $usual = $api;
        $lock = 'SELECT id FROM players WHERE id=? FOR UPDATE';
        $database = new App\Database(
            (new Configuration())->setMiddlewares([new Before($lock, $signOut)]),
        );
        $auth2 = new App\Auth($database);
        $pub = new App\PublicTown($database, $auth2);
        $saves2 = new App\SaveService($database, $auth2, $pub);
        $api = new App\ApiController($auth2, $saves2, $pub, $database);
        try {
            $body = ['token' => $tab, 'sequence' => $sequence];
            return callApi($method, "villages/$shared/presence", $body, $leaver);
        } finally {
            $api = $usual;
        }
    };
    status(200, $visit('DELETE', 1), 'departure');
    check($locks === 0, 'a departure does not lock the player');
    $tab = bin2hex(random_bytes(32));
    status(401, $visit('POST', 1), 'visit after signing out everywhere');
    check(
        !$db
            ->get()
            ->fetchOne('SELECT id FROM visitor_visits WHERE visitor_key=?', [
                $auth->visitorKey($leaver['id']),
            ]),
        'a signed-out player leaves no visit',
    );
    echo "Concurrent town-slot and revision checks passed.\n";
} finally {
    cleanup();
}
