---------------------------- MODULE CarriedWins ----------------------------
(* Two devices win puzzles on the same save. The first upload stays the cloud save; the  *)
(* other device's wins are added to it (SaveIntegrity::carryWins), each at most once.    *)
EXTENDS Naturals, FiniteSets, Sequences
CONSTANTS Devices, Levels, MaxWins, MaxRestores, MaxOldWrites, Steps, Remembered,
    Replays, Mutation

VARIABLES
    cloud,     \* rev, seq, gen, levels, the list of counted wins (from, ids), and mark:
               \* the last revision a server with the list wrote, 0 before the first
    device,    \* what each device plays on: rev, seq, gen, levels and its journal
    copies,    \* replaced copies: seq, gen, journal, settled
    paid,      \* how often each win was paid
    firsts,    \* how often each level paid as a first completion since the last restore
    counted,   \* wins that reached the cloud, added or already there
    undone,    \* wins made before the latest restore
    revived,   \* one of them came back by itself
    lied,      \* a device was told its wins were added while its town lacked some
    made, restores, oldWrites
vars == <<cloud, device, copies, paid, firsts, counted, undone, revived, lied, made, restores,
          oldWrites>>

Range(s) == {s[i] : i \in 1..Len(s)}
Max(a, b) == IF a > b THEN a ELSE b
MaxOf(S) == CHOOSE x \in S : \A y \in S : x >= y
Ids == Devices \X (1..MaxWins)
NoWins == [from |-> 0, ids |-> {}]

Init ==
    /\ cloud = [rev |-> 1, seq |-> 0, gen |-> 0, levels |-> {}, list |-> NoWins,
                mark |-> 0]
    /\ device = [d \in Devices |-> [rev |-> 1, seq |-> 0, gen |-> 0, levels |-> {}, journal |-> <<>>]]
    /\ copies = [d \in Devices |-> {}]
    /\ paid = [i \in Ids |-> 0]
    /\ firsts = [l \in Levels |-> 0]
    /\ counted = {} /\ undone = {} /\ revived = FALSE /\ lied = FALSE
    /\ made = [d \in Devices |-> 0] /\ restores = 0 /\ oldWrites = 0

\* A win is the last of Steps journal actions: its run, its moves and its chests come first.
\* A device wins its next level, or replays one: with the museum (`Replays`), or once it has them all.
\* `first`: this device had not completed the level before.
CanReplay(levels) == Replays \/ levels = Levels
Win(d, l) ==
    /\ made[d] < MaxWins
    /\ \A k \in Levels : k < l => k \in device[d].levels
    /\ l \in device[d].levels => CanReplay(device[d].levels)
    /\ made' = [made EXCEPT ![d] = @ + 1]
    /\ device' = [device EXCEPT
         ![d].levels = @ \cup {l},
         ![d].journal = Append(@, [id |-> <<d, made[d] + 1>>, level |-> l,
                                   first |-> l \notin device[d].levels,
                                   seq |-> device[d].seq + Steps * (Len(device[d].journal) + 1)])]
    /\ UNCHANGED <<cloud, copies, paid, firsts, counted, undone, revived, lied, restores, oldWrites>>

\* winsCounted(): a server without the list wrote last.
Foreign(c) == Mutation # "trusts_old_saves" /\ c.mark # 0 /\ c.mark # c.rev
\* countedWins(): the list, or a new one after such a save and for a save without one.
Known(c) == IF Foreign(c) \/ c.mark = 0 THEN [from |-> c.seq, ids |-> {}] ELSE c.list
\* What a server with the list writes over c.
Written(c, next) ==
    [next EXCEPT !.rev = c.rev + 1, !.mark = c.rev + 1,
                 !.gen = IF Foreign(c) THEN c.rev ELSE c.gen]
\* countWin(): only the newest are remembered; the list then vouches for nothing up to the oldest.
Remember(list, w) ==
    LET ids == list.ids \cup {[id |-> w.id, seq |-> w.seq]}
        oldest == CHOOSE x \in ids : \A y \in ids : x.seq <= y.seq
    IN IF Cardinality(ids) <= Remembered THEN [list EXCEPT !.ids = ids]
       ELSE [list EXCEPT !.ids = ids \ {oldest},
                         !.from = IF Mutation = "forgets_silently" THEN @ ELSE Max(@, oldest.seq)]

\* The server's work on one journal: s carries the save, its list and the payments.
RECURSIVE Replay(_, _, _)
Replay(s, journal, carrying) ==
    IF journal = <<>> THEN s
    ELSE LET w == Head(journal)
             isCounted == Mutation # "remembers_nothing" /\ w.id \in {x.id : x \in s.list.ids}
             unknown == Mutation # "remembers_nothing" /\ w.seq <= s.list.from
             locked == \E k \in Levels : k < w.level /\ k \notin s.levels
             pays == \/ w.level \notin s.levels
                     \/ Mutation = "pays_both_devices"
                     \/ CanReplay(s.levels) /\ (~w.first \/ Mutation = "asks_the_merged_town")
             next == IF carrying /\ isCounted THEN [s EXCEPT !.reached = @ \cup {w.id}]
                     ELSE IF carrying /\ (unknown \/ locked) THEN s
                     ELSE [s EXCEPT
                         !.levels = @ \cup {w.level},
                         !.list = Remember(@, w),
                         !.added = @ \cup {w.id},
                         !.reached = @ \cup {w.id},
                         !.paid = IF pays THEN [@ EXCEPT ![w.id] = @ + 1] ELSE @,
                         !.firsts = IF pays /\ w.first
                                    THEN [@ EXCEPT ![w.level] = @ + 1] ELSE @]
         IN Replay(next, Tail(journal), carrying)
Work == [levels |-> cloud.levels, list |-> Known(cloud), added |-> {}, reached |-> {},
         paid |-> paid, firsts |-> firsts]

Adopted(c) == [rev |-> c.rev, seq |-> c.seq, gen |-> c.gen, levels |-> c.levels, journal |-> <<>>]
CopyOf(d, settled) == [gen |-> device[d].gen, journal |-> device[d].journal, settled |-> settled]

\* An ordinary upload on the current revision. `old`: by a server that does not keep the list.
Upload(d, old, reply) ==
    /\ device[d].journal # <<>> /\ device[d].rev = cloud.rev
    /\ old => oldWrites < MaxOldWrites
    /\ oldWrites' = IF old THEN oldWrites + 1 ELSE oldWrites
    /\ LET s == Replay(Work, device[d].journal, FALSE)
           seq == cloud.seq + Steps * Len(device[d].journal)
           c == IF old THEN [cloud EXCEPT !.rev = @ + 1, !.seq = seq, !.levels = s.levels]
                ELSE Written(cloud, [cloud EXCEPT !.seq = seq, !.levels = s.levels, !.list = s.list])
       IN /\ cloud' = c
          /\ paid' = s.paid /\ firsts' = s.firsts /\ counted' = counted \cup s.reached
          /\ device' = IF reply THEN [device EXCEPT ![d] = Adopted(c)] ELSE device
    /\ UNCHANGED <<copies, undone, revived, lied, made, restores>>

\* A save without a win, which leaves the other device behind.
Save(d, old) ==
    /\ device[d].journal = <<>> /\ device[d].rev = cloud.rev /\ oldWrites < MaxOldWrites
    /\ oldWrites' = oldWrites + 1
    /\ LET c == IF old THEN [cloud EXCEPT !.rev = @ + 1, !.seq = @ + 1]
                ELSE Written(cloud, [cloud EXCEPT !.seq = @ + 1, !.list = Known(cloud)])
       IN cloud' = c /\ device' = [device EXCEPT ![d] = Adopted(c)]
    /\ UNCHANGED <<copies, paid, firsts, counted, undone, revived, lied, made, restores>>

\* PUT /towns/{id}/wins for one journal, in one transaction under the row lock.
Carried(gen, journal) ==
    LET sameLine == (gen = cloud.gen /\ ~Foreign(cloud)) \/ Mutation = "ignores_restores"
        s == IF sameLine THEN Replay(Work, journal, TRUE) ELSE Work
        \* Above every win it remembers, so that what is played next is numbered after them.
        seq == IF Mutation = "seals_by_count" THEN cloud.seq + Cardinality(s.added)
               ELSE MaxOf({cloud.seq + Cardinality(s.added)} \cup {w.seq : w \in s.list.ids})
        c == IF s.added = {} THEN cloud
             ELSE Written(cloud, [cloud EXCEPT !.seq = seq, !.levels = s.levels, !.list = s.list])
    IN [cloud |-> c, work |-> s]
Serve(r) ==
    /\ cloud' = r.cloud
    /\ paid' = r.work.paid /\ firsts' = r.work.firsts
    /\ counted' = counted \cup r.work.reached
    /\ revived' = (revived \/ r.work.added \cap undone # {})
\* The notice "what you won was added to it", for a device that now plays on `town`.
Tell(told, journal, r, town) ==
    lied' = (lied \/ (told /\ ~(/\ {w.id : w \in Range(journal)} \subseteq r.work.reached
                               /\ {w.level : w \in Range(journal)} \subseteq town.levels)))
AllKept(journal, r) ==
    Mutation = "announces_early" \/ {w.id : w \in Range(journal)} \subseteq r.work.reached

\* conflict(): another save came first. With the answer, the device keeps its copy and adopts.
KeepWins(d, reply) ==
    /\ device[d].journal # <<>> /\ device[d].rev # cloud.rev
    /\ LET r == Carried(device[d].gen, device[d].journal)
       IN /\ Serve(r)
          /\ Tell(reply /\ AllKept(device[d].journal, r), device[d].journal, r, r.cloud)
          /\ IF reply
             THEN /\ copies' = [copies EXCEPT ![d] = @ \cup {CopyOf(d, TRUE)}]
                  /\ device' = [device EXCEPT ![d] = Adopted(r.cloud)]
             ELSE UNCHANGED <<copies, device>>
    /\ UNCHANGED <<undone, made, restores, oldWrites>>
\* The same without wins being taken: 1.3.x, or a server that fails.
AdoptOnly(d) ==
    /\ device[d].journal # <<>> /\ device[d].rev # cloud.rev
    /\ copies' = IF Mutation = "drops_the_copy" THEN copies
                 ELSE [copies EXCEPT ![d] = @ \cup {CopyOf(d, FALSE)}]
    /\ device' = [device EXCEPT ![d] = Adopted(cloud)]
    /\ UNCHANGED <<cloud, paid, firsts, counted, undone, revived, lied, made, restores, oldWrites>>
\* rescueWins(): an older copy, before the town opens and with nothing else unsynced. The answer
\* is lost, its save is adopted, or it is declined because the town changed here meanwhile.
Rescue(d, copy, outcome) ==
    /\ device[d].journal = <<>> /\ ~copy.settled
    /\ LET r == Carried(copy.gen, copy.journal)
           told == \/ outcome = "adopted" /\ AllKept(copy.journal, r)
                   \/ outcome = "declined" /\ Mutation = "announces_early"
       IN /\ Serve(r)
          /\ device' = IF outcome = "adopted" THEN [device EXCEPT ![d] = Adopted(r.cloud)]
                       ELSE device
          /\ Tell(told, copy.journal, r, device'[d])
          /\ copies' = IF outcome = "lost" THEN copies
                       ELSE [copies EXCEPT
                               ![d] = (@ \ {copy}) \cup {[copy EXCEPT !.settled = TRUE]}]
    /\ UNCHANGED <<undone, made, restores, oldWrites>>
Pull(d) ==
    /\ device[d].journal = <<>> /\ device[d].rev # cloud.rev
    /\ device' = [device EXCEPT ![d] = Adopted(cloud)]
    /\ UNCHANGED <<cloud, copies, paid, firsts, counted, undone, revived, lied, made, restores,
                   oldWrites>>
AllWon == {<<d, n>> : d \in Devices, n \in 1..MaxWins} \cap
          UNION {{<<d, n>> : n \in 1..made[d]} : d \in Devices}
\* The player, or support, goes back to the first save on purpose. An older server restores its
\* list and generation with it, and leaves the mark. Before the first mark nobody can tell.
Restore(d, old) ==
    /\ device[d].journal = <<>> /\ device[d].rev = cloud.rev
    /\ IF old THEN /\ cloud.mark # 0 /\ oldWrites < MaxOldWrites
                   /\ oldWrites' = oldWrites + 1 /\ UNCHANGED restores
       ELSE restores < MaxRestores /\ restores' = restores + 1 /\ UNCHANGED oldWrites
    /\ LET c == IF old THEN [rev |-> cloud.rev + 1, seq |-> 0, gen |-> 0, levels |-> {},
                             list |-> NoWins, mark |-> cloud.mark]
                ELSE [rev |-> cloud.rev + 1, seq |-> cloud.seq, gen |-> Max(cloud.rev, cloud.gen) + 1,
                      levels |-> {}, list |-> [from |-> cloud.seq, ids |-> {}],
                      mark |-> cloud.rev + 1]
       IN cloud' = c /\ device' = [device EXCEPT ![d] = Adopted(c)]
    /\ firsts' = [l \in Levels |-> 0] /\ undone' = AllWon
    /\ UNCHANGED <<copies, paid, counted, revived, lied, made>>

Next == \E d \in Devices :
    \/ \E l \in Levels : Win(d, l)
    \/ \E old, reply \in BOOLEAN : Upload(d, old, reply)
    \/ \E old \in BOOLEAN : Save(d, old)
    \/ \E reply \in BOOLEAN : KeepWins(d, reply)
    \/ AdoptOnly(d) \/ Pull(d)
    \/ \E old \in BOOLEAN : Restore(d, old)
    \/ \E copy \in copies[d], outcome \in {"adopted", "declined", "lost"} : Rescue(d, copy, outcome)
Spec == Init /\ [][Next]_vars

---------------------------------------------------------------------------
Won(d) == {<<d, n>> : n \in 1..made[d]}
Held(d) == {w.id : w \in Range(device[d].journal)}
           \cup UNION {{w.id : w \in Range(c.journal)} : c \in copies[d]}

EachWinPaysOnce == \A i \in Ids : paid[i] <= 1
EachLevelPaysOnce == \A l \in Levels : firsts[l] <= 1
NothingSilentlyLost == \A d \in Devices : Won(d) \subseteq counted \cup Held(d)
RestoresStand == ~revived
\* Whoever plays on from this save numbers new wins above all that the list stands for.
NewWinsAreNew == ~Foreign(cloud) =>
    cloud.list.from <= cloud.seq /\ \A w \in cloud.list.ids : w.seq <= cloud.seq
NoticeIsTrue == ~lied
Unlocked == \A l \in cloud.levels, k \in Levels : k < l => k \in cloud.levels
RevisionsOnlyRise == \A d \in Devices : device[d].rev <= cloud.rev

\* Must fail: these cases have to be explored.
NeverBothDevices == ~(\E a, b \in counted : a[1] # b[1])
NeverRescued == \A d \in Devices : \A c \in copies[d] : ~(c.settled /\ \E w \in Range(c.journal) : w.id \in counted /\ cloud.gen > 0)
NeverForgotten == cloud.list.from = 0 \/ cloud.gen > 0 \/ oldWrites > 0
NeverUndoneByAnOldServer == ~(Foreign(cloud) /\ cloud.seq = 0 /\ counted # {})
=============================================================================
