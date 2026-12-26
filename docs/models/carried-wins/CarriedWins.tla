---------------------------- MODULE CarriedWins ----------------------------
(* Two devices win puzzles on the same save. The first upload stays the cloud save; the  *)
(* other device's wins are added to it (SaveIntegrity::carryWins), each at most once.    *)
EXTENDS Naturals, FiniteSets, Sequences
CONSTANTS Devices, Levels, MaxWins, MaxRestores, MaxOldWrites, Steps, Remembered,
    Replays, Mutation

VARIABLES
    cloud,     \* rev, seq, gen, levels, and the list of counted wins: from, to, ids
    device,    \* what each device plays on: rev, seq, gen, levels and its journal
    copies,    \* replaced copies: seq, gen, journal, settled
    paid,      \* how often each win was paid
    firsts,    \* how often each level paid as a first completion since the last restore
    counted,   \* wins that reached the cloud, added or already there
    revived,   \* a win from before a restore came back by itself
    made, restores, oldWrites
vars == <<cloud, device, copies, paid, firsts, counted, revived, made, restores, oldWrites>>

Range(s) == {s[i] : i \in 1..Len(s)}
Max(a, b) == IF a > b THEN a ELSE b
MaxOf(S) == CHOOSE x \in S : \A y \in S : x >= y
Ids == Devices \X (1..MaxWins)
NoWins == [from |-> 0, to |-> 0, ids |-> {}]

Init ==
    /\ cloud = [rev |-> 1, seq |-> 0, gen |-> 0, levels |-> {}, list |-> NoWins]
    /\ device = [d \in Devices |-> [rev |-> 1, seq |-> 0, gen |-> 0, levels |-> {}, journal |-> <<>>]]
    /\ copies = [d \in Devices |-> {}]
    /\ paid = [i \in Ids |-> 0]
    /\ firsts = [l \in Levels |-> 0]
    /\ counted = {} /\ revived = FALSE
    /\ made = [d \in Devices |-> 0] /\ restores = 0 /\ oldWrites = 0

\* A win is the last of Steps journal actions: its run, its moves and its chests come first.
\* A device wins its next level, or replays one where the museum allows it.
Win(d, l) ==
    /\ made[d] < MaxWins
    /\ \A k \in Levels : k < l => k \in device[d].levels
    /\ l \in device[d].levels => Replays
    /\ made' = [made EXCEPT ![d] = @ + 1]
    /\ device' = [device EXCEPT
         ![d].levels = @ \cup {l},
         ![d].journal = Append(@, [id |-> <<d, made[d] + 1>>, level |-> l,
                                   seq |-> device[d].seq + Steps * (Len(device[d].journal) + 1)])]
    /\ UNCHANGED <<cloud, copies, paid, firsts, counted, revived, restores, oldWrites>>

\* countedWins(): the list, or a new one when a server without it wrote in between.
Known(c) ==
    IF c.list.to = c.seq THEN c.list
    ELSE [from |-> IF Mutation = "rollback_forgets" THEN c.seq
                   ELSE MaxOf({c.seq, c.list.from} \cup {w.seq : w \in c.list.ids}),
          to |-> c.seq, ids |-> {}]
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
             pays == w.level \notin s.levels \/ Replays \/ Mutation = "pays_both_devices"
             next == IF carrying /\ isCounted THEN [s EXCEPT !.reached = @ \cup {w.id}]
                     ELSE IF carrying /\ (unknown \/ locked) THEN s
                     ELSE [s EXCEPT
                         !.levels = @ \cup {w.level},
                         !.list = Remember(@, w),
                         !.added = @ + 1,
                         !.reached = @ \cup {w.id},
                         !.paid = IF pays THEN [@ EXCEPT ![w.id] = @ + 1] ELSE @,
                         !.firsts = IF pays /\ (w.level \notin s.levels \/ ~Replays)
                                    THEN [@ EXCEPT ![w.level] = @ + 1] ELSE @]
         IN Replay(next, Tail(journal), carrying)
Work == [levels |-> cloud.levels, list |-> Known(cloud), added |-> 0, reached |-> {},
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
           c == [cloud EXCEPT !.rev = @ + 1, !.seq = seq, !.levels = s.levels,
                              !.list = IF old THEN @ ELSE [s.list EXCEPT !.to = seq]]
       IN /\ cloud' = c
          /\ paid' = s.paid /\ firsts' = s.firsts /\ counted' = counted \cup s.reached
          /\ device' = IF reply THEN [device EXCEPT ![d] = Adopted(c)] ELSE device
    /\ UNCHANGED <<copies, revived, made, restores>>

\* A save without a win, which leaves the other device behind.
Save(d, old) ==
    /\ device[d].journal = <<>> /\ device[d].rev = cloud.rev /\ oldWrites < MaxOldWrites
    /\ oldWrites' = oldWrites + 1
    /\ LET c == [cloud EXCEPT !.rev = @ + 1, !.seq = @ + 1,
                              !.list = IF old THEN @ ELSE [Known(cloud) EXCEPT !.to = cloud.seq + 1]]
       IN cloud' = c /\ device' = [device EXCEPT ![d] = Adopted(c)]
    /\ UNCHANGED <<copies, paid, firsts, counted, revived, made, restores>>

\* PUT /towns/{id}/wins for one journal, in one transaction under the row lock.
Carried(gen, journal) ==
    LET sameLine == gen = cloud.gen \/ Mutation = "ignores_restores"
        s == IF sameLine THEN Replay(Work, journal, TRUE) ELSE Work
        c == IF s.added = 0 THEN cloud
             ELSE [cloud EXCEPT !.rev = @ + 1, !.seq = @ + s.added, !.levels = s.levels,
                                !.list = [s.list EXCEPT !.to = cloud.seq + s.added]]
    IN [cloud |-> c, work |-> s]
Serve(r, gen) ==
    /\ cloud' = r.cloud
    /\ paid' = r.work.paid /\ firsts' = r.work.firsts
    /\ counted' = counted \cup r.work.reached
    /\ revived' = (revived \/ (r.work.added > 0 /\ gen # cloud.gen))

\* conflict(): another save came first. With the answer, the device keeps its copy and adopts.
KeepWins(d, reply) ==
    /\ device[d].journal # <<>> /\ device[d].rev # cloud.rev
    /\ LET r == Carried(device[d].gen, device[d].journal)
       IN /\ Serve(r, device[d].gen)
          /\ IF reply
             THEN /\ copies' = [copies EXCEPT ![d] = @ \cup {CopyOf(d, TRUE)}]
                  /\ device' = [device EXCEPT ![d] = Adopted(r.cloud)]
             ELSE UNCHANGED <<copies, device>>
    /\ UNCHANGED <<made, restores, oldWrites>>
\* The same without wins being taken: 1.3.x, or a server that fails.
AdoptOnly(d) ==
    /\ device[d].journal # <<>> /\ device[d].rev # cloud.rev
    /\ copies' = IF Mutation = "drops_the_copy" THEN copies
                 ELSE [copies EXCEPT ![d] = @ \cup {CopyOf(d, FALSE)}]
    /\ device' = [device EXCEPT ![d] = Adopted(cloud)]
    /\ UNCHANGED <<cloud, paid, firsts, counted, revived, made, restores, oldWrites>>
\* rescueWins(): an older copy, before the town opens and with nothing else unsynced.
Rescue(d, copy, reply) ==
    /\ device[d].journal = <<>> /\ ~copy.settled
    /\ LET r == Carried(copy.gen, copy.journal)
       IN /\ Serve(r, copy.gen)
          /\ IF reply
             THEN /\ copies' = [copies EXCEPT ![d] = (@ \ {copy}) \cup {[copy EXCEPT !.settled = TRUE]}]
                  /\ device' = [device EXCEPT ![d] = Adopted(r.cloud)]
             ELSE UNCHANGED <<copies, device>>
    /\ UNCHANGED <<made, restores, oldWrites>>
Pull(d) ==
    /\ device[d].journal = <<>> /\ device[d].rev # cloud.rev
    /\ device' = [device EXCEPT ![d] = Adopted(cloud)]
    /\ UNCHANGED <<cloud, copies, paid, firsts, counted, revived, made, restores, oldWrites>>
\* The player, or support, goes back to the first save on purpose.
Restore(d) ==
    /\ restores < MaxRestores /\ device[d].journal = <<>> /\ device[d].rev = cloud.rev
    /\ restores' = restores + 1
    /\ LET c == [cloud EXCEPT !.rev = @ + 1, !.gen = @ + 1, !.levels = {},
                              !.list = [from |-> cloud.seq, to |-> cloud.seq, ids |-> {}]]
       IN cloud' = c /\ device' = [device EXCEPT ![d] = Adopted(c)]
    /\ firsts' = [l \in Levels |-> 0]
    /\ UNCHANGED <<copies, paid, counted, revived, made, oldWrites>>

Next == \E d \in Devices :
    \/ \E l \in Levels : Win(d, l)
    \/ \E old, reply \in BOOLEAN : Upload(d, old, reply)
    \/ \E old \in BOOLEAN : Save(d, old)
    \/ \E reply \in BOOLEAN : KeepWins(d, reply)
    \/ AdoptOnly(d) \/ Pull(d) \/ Restore(d)
    \/ \E copy \in copies[d], reply \in BOOLEAN : Rescue(d, copy, reply)
Spec == Init /\ [][Next]_vars

---------------------------------------------------------------------------
Won(d) == {<<d, n>> : n \in 1..made[d]}
Held(d) == {w.id : w \in Range(device[d].journal)}
           \cup UNION {{w.id : w \in Range(c.journal)} : c \in copies[d]}

EachWinPaysOnce == \A i \in Ids : paid[i] <= 1
EachLevelPaysOnce == ~Replays => \A l \in Levels : firsts[l] <= 1
NothingSilentlyLost == \A d \in Devices : Won(d) \subseteq counted \cup Held(d)
RestoresStand == ~revived
Unlocked == \A l \in cloud.levels, k \in Levels : k < l => k \in cloud.levels
RevisionsOnlyRise == \A d \in Devices : device[d].rev <= cloud.rev

\* Must fail: these cases have to be explored.
NeverBothDevices == ~(\E a, b \in counted : a[1] # b[1])
NeverRescued == \A d \in Devices : \A c \in copies[d] : ~(c.settled /\ \E w \in Range(c.journal) : w.id \in counted /\ cloud.gen > 0)
NeverForgotten == cloud.list.from = 0 \/ cloud.gen > 0 \/ oldWrites > 0
=============================================================================
