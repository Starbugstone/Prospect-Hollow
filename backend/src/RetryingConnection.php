<?php
declare(strict_types=1);
namespace App;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Exception\DeadlockException;

/**
 * Every transaction of the app replays when the database aborts it as a deadlock, so work
 * passed to transactional() reads its rows again and keeps side effects (mail, files) outside.
 * Nested work joins the outer transaction, without a savepoint: a deadlock discards the
 * savepoints too, and failing to roll back to one would hide the deadlock from the retry.
 */
final class RetryingConnection extends Connection
{
    /** Tries of one outermost transaction, the first included, before a deadlock surfaces. */
    public const DEADLOCK_ATTEMPTS = 4;

    public function transactional(\Closure $func): mixed
    {
        if ($this->getTransactionNestingLevel() > 0) {
            try {
                return $func($this);
            } catch (\Throwable $error) {
                // Half of the nested work may be written: the outer transaction must not commit.
                $this->setRollbackOnly();
                throw $error;
            }
        }
        for ($attempt = 1; ; $attempt++) {
            try {
                return parent::transactional($func);
            } catch (DeadlockException $error) {
                if ($attempt >= self::DEADLOCK_ATTEMPTS) {
                    throw $error;
                }
                // The winner commits during the pause: 5 to 20 ms, then up to 40 and 80 ms.
                // A random length keeps the aborted requests from meeting again in step.
                usleep(random_int(5000, 20000 << ($attempt - 1)));
            }
        }
    }
}
