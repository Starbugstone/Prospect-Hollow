<?php
declare(strict_types=1);

// Replay the exported long, slow level-one win, including its real chest claim.
// Only the starting records and the museum under construction differ.
function museumReplay(object $win, int $levels): object
{
    $flow = json_decode(json_encode($win, JSON_THROW_ON_ERROR), false, 64, JSON_THROW_ON_ERROR);
    foreach ([$flow->before, $flow->after] as $index => $profile) {
        $profile->records = (object) array_fill(1, $levels, ['score' => 100, 'stars' => 1]);
        $profile->records->{'1'} = (object) ['score' => 50000, 'stars' => 3, 'bestTimeMs' => 5000];
        $profile->town->completedRuns = $levels + $index;
        $profile->town->projects = (object) [
            'museum' => (object) [
                'id' => 'museum',
                'stage' => 1,
                'required' => 1,
                'wins' => $index,
            ],
        ];
    }
    return $flow;
}
