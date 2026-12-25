<?php
declare(strict_types=1);
/**
 * The game's data files are compressed, API answers never are (backend/public/.htaccess).
 * The live host only compresses by type, so data files must also have the type of a script
 * (backend/public/assets/.htaccess), and still be kept like every hashed asset.
 * Apache only compresses successful answers of more than 64 bytes, whatever the rule says,
 * so the API is checked with the privacy contact: a public answer an admin can make long.
 * Store a contact of 100 characters or more first, then name one served data file:
 *   TEST_HTTP_ORIGIN=http://localhost:8094 php backend/tests/compression-http.php assets/x.json
 */
$origin = getenv('TEST_HTTP_ORIGIN');
if (!$origin || !preg_match('~^http://(localhost|127\\.0\\.0\\.1):[0-9]+$~D', $origin)) {
    exit(2);
}
$dataFile = trim($argv[1] ?? '');
if (!preg_match('~^assets/[\w.-]+\.json$~D', $dataFile)) {
    throw new RuntimeException('Name a data file to check: "' . $dataFile . '" is not one.');
}
/** @return array{status: int, type: string, encoding: string, cache: string, body: string} */
function fetchCompressed(string $path): array
{
    global $origin;
    $body = file_get_contents(
        $origin . '/' . $path,
        false,
        stream_context_create([
            'http' => [
                'header' => 'Accept-Encoding: gzip',
                'ignore_errors' => true,
                'timeout' => 30,
            ],
        ]),
    );
    if ($body === false) {
        throw new RuntimeException($path . ' could not be fetched.');
    }
    preg_match('/\s(\d{3})\s/', $http_response_header[0], $status);
    $headers = [];
    foreach (array_slice($http_response_header, 1) as $line) {
        [$name, $value] = explode(':', $line, 2) + [1 => ''];
        $headers[strtolower($name)] = trim($value);
    }
    return [
        'status' => (int) $status[1],
        'type' => explode(';', $headers['content-type'] ?? '')[0],
        'encoding' => $headers['content-encoding'] ?? '',
        'cache' => $headers['cache-control'] ?? '',
        'body' => $body,
    ];
}
$data = fetchCompressed($dataFile);
if ($data['status'] !== 200 || $data['type'] !== 'application/javascript') {
    throw new RuntimeException(
        $dataFile . ' does not have the type of a script (backend/public/assets/.htaccess).',
    );
}
if (!str_contains($data['cache'], 'immutable')) {
    throw new RuntimeException($dataFile . ' is not cached (backend/public/assets/.htaccess).');
}
if ($data['encoding'] !== 'gzip') {
    throw new RuntimeException($dataFile . ' is sent uncompressed (backend/public/.htaccess).');
}
json_decode((string) gzdecode($data['body']), flags: JSON_THROW_ON_ERROR);
$answer = fetchCompressed('api/v1/privacy');
if ($answer['encoding'] !== '') {
    throw new RuntimeException(
        'API answers are compressed. They must not be (backend/public/.htaccess).',
    );
}
if ($answer['status'] !== 200 || strlen($answer['body']) < 100) {
    throw new RuntimeException(
        'The privacy answer is too short to prove anything. Store a long privacy contact first.',
    );
}
echo "Data files are compressed and API answers are not.\n";
