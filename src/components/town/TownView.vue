<template>
  <main class="town-view" :style="{ '--town-tab-height': `${tabHeight}px` }">
    <section class="town-world" :aria-label="t('Your town')">
      <div
        ref="mapFrame"
        class="town-map-frame"
        :class="{
          'town-has-raid': playingRaid,
          'town-fullscreen': fullscreen,
          'town-labels-hidden': !settings.showVillageLabels,
          'town-in-cinematic': eraPlaying || openingPresentation,
        }"
      >
        <div v-if="!playingRaid" class="town-resource-bar">
          <div class="town-map-corner">
            <SaveStatusPill
              v-if="cloudAccount"
              :active="townMenuActive"
              :introduce="!tutorial && campaign.completedCount > 0"
            />
          </div>
          <div class="town-map-status" role="group" :aria-label="t('Town savings')">
            <TownIcon name="coin" /><strong>{{ number(town.coins) }}</strong>
            <TownMoonstoneBalance v-if="town.buildings.spaceElevator > 0" :town="town" />
            <template v-if="campaign.builderHammers > 0">
              <i aria-hidden="true"></i
              ><img
                src="/art/rewards/builder-hammer.svg"
                :alt="t('Builder hammers')"
                :title="
                  t('Builder hammers: {count}/{cap}', {
                    count: campaign.builderHammers,
                    cap: HAMMER_CAPACITY,
                  })
                "
              /><strong>{{ campaign.builderHammers }}</strong>
            </template>
          </div>
        </div>
        <button
          v-if="projectGoal && !playingRaid"
          class="town-project-goal"
          :aria-label="
            t('{project}: {count}/{total}. Finish it for a builder hammer.', {
              project: t(projectGoal.title),
              count: projectGoal.done,
              total: projectGoal.total,
            })
          "
          @click="dialogMode = 'projects'"
        >
          <img src="/art/rewards/builder-hammer.svg" alt="" />
          <span
            ><small>{{ t(projectGoal.title) }}</small
            ><progress :value="projectGoal.done" :max="projectGoal.total"></progress
          ></span>
          <b>{{ projectGoal.done }}/{{ projectGoal.total }}</b>
        </button>
        <div v-if="playingRaid" class="town-raid-banner" role="status" aria-live="polite">
          <span class="town-kicker"
            >{{ t(eventHeading(playingRaid))
            }}<template v-if="eventKind(playingRaid) === 'bandits'">
              · {{ t('{count} riders', { count: playingRaid.gangSize }) }}</template
            ></span
          >
          <strong>{{ t(raidPhase) }}</strong>
          <TownDefenseStatus
            class="raid-visual-status"
            :town="eventTown"
            @select="inspectBuilding"
          />
          <p>
            {{
              t(
                raidPhase === 'The raid has passed'
                  ? banditStory.text
                  : eventKind(playingRaid) === 'bandits'
                    ? 'A little trouble on the trail. Your buildings and last 50 coins are safe.'
                    : 'Watch the town respond, or skip to the saved outcome.',
              )
            }}
          </p>
          <p v-if="playingRaid.bellRung" class="town-bell-feedback">
            {{ t('Bell rung · remaining loss: {coins} coins', { coins: playingRaid.loss }) }}
          </p>
          <div
            v-if="readyRaidDefenses.length || canRingTownBell(eventTown)"
            class="town-raid-defenses"
          >
            <button
              v-for="id in readyRaidDefenses"
              :key="id"
              class="town-secondary"
              @click="selectBuilding(id)"
            >
              {{ t('Finish {building}', { building: t(BUILDING_BY_ID[id].shortName) }) }}
            </button>
            <button v-if="canRingTownBell(eventTown)" class="town-secondary" @click="ringBell">
              <TownIcon name="bell" />{{ t('Ring town bell · halve the loss') }}
            </button>
          </div>
          <div class="town-raid-actions">
            <div
              v-if="fullscreen"
              class="town-map-wallet"
              role="group"
              :aria-label="t('Town savings')"
            >
              <TownIcon name="coin" /><strong>{{ number(town.coins) }}</strong>
            </div>
            <button class="town-secondary" @click="finishRaid">
              {{ t(raidPhase === 'The raid has passed' ? 'Continue' : 'Skip animation') }}
            </button>
          </div>
        </div>
        <!-- The foot of the map on a phone: the save warning, the waiting-event notice and the
             commission pill, stacked so none covers another. Elsewhere each keeps its own place. -->
        <div class="town-map-foot">
          <p
            v-if="(campaign.saveWarning || campaign.inventoryNotice) && !playingRaid"
            role="status"
            class="town-map-notice"
          >
            {{ t(campaign.saveWarning || campaign.inventoryNotice) }}
          </p>
          <TownSettlementNotice
            v-if="active && waitingEvent"
            :key="waitingEvent.key"
            :destination="waitingEvent.settlement"
            @watch="watchWaitingEvent"
          />
          <!-- The pill steps aside while a raid, an era cinematic or a presentation plays. -->
          <TownCommissionGoal
            v-if="commissionGoal && !playingRaid && !eraPlaying && !openingPresentation"
            :status="commissionGoal"
            @open="selectBuilding(commissionGoal.site)"
          />
        </div>
        <TownVisitorNotice
          :notice="visitorNotice"
          @dismiss="dismissVisitorNotice"
          @find="findVisitor"
        />
        <TownScene
          ref="townScene"
          @settlement-change="settlement = $event"
          :active="active"
          :town="sceneTown"
          :live-visitors="liveVisitors"
          :live-visitor-town-id="visitorTownId"
          :cinematic="eraPlaying"
          @cinematic-ready="eraReady = true"
          @cinematic-unavailable="eraFallback = true"
          :presentation="openingPresentation"
          @presentation-ready="presentationReady = true"
          @presentation-unavailable="presentationFallback = true"
          :forge-collectible="forgeCollectible"
          :builder-hammers="campaign.builderHammers"
          :selected="dialogMode === 'monument' ? monumentSite : selected"
          :coach-plot="coaching ? tutorial.target.plot : null"
          :coach-bubble="coachBubble"
          :reduced-motion="settings.reducedMotion"
          :paused="
            !active ||
            paused ||
            settings.isSettingsOpen ||
            mineEntryPending ||
            museumOpen ||
            collectionOpen ||
            !!dialogMode ||
            firstLightsOpen ||
            tourOpen
          "
          :next-level="campaign.nextLevel"
          :replays="!campaign.newLevelsLeft"
          :raid="playingRaid"
          :raid-defense-ids="readyRaidDefenses"
          :construction="construction"
          :need-chips="needs.demand && !playingRaid ? needChips : []"
          :goal-pills="{
            project: !!projectGoal && !playingRaid,
            commission: !!commissionGoal && !playingRaid,
          }"
          :guidance="sceneGuidance"
          @select="selectBuilding($event, KEEP_CAMERA)"
          @inspect="inspectBuilding($event, KEEP_CAMERA)"
          @locate="inspectBuilding"
          @mine="goMining"
          @raid-phase="raidPhase = $event"
          @raid-cue="playRaidCue"
          @raid-complete="finishRaid"
          @camera-distance="cameraDistance = $event"
          @vip-spend="collectVipSpending"
          @guest-vip="campaign.markGuestSeen"
          @find="findHidden"
          @find-zoom="zoomForFind"
        />
        <TownResourceCollection
          v-if="collection"
          :key="collection.serial"
          :amount="collection.amount"
          :resource="collection.resource"
          :origin="collection.origin"
          :reduced-motion="settings.reducedMotion"
          @cue="game.audioManager?.playArcadeCue?.($event.name, $event.index)"
          @close="collection = null"
        />
        <TownResourceCollection
          v-for="reward in vipCollections"
          :key="`vip-${reward.serial}`"
          :amount="reward.amount"
          resource="vip-coins"
          :origin="reward.origin"
          :reduced-motion="settings.reducedMotion"
          @cue="game.audioManager?.playArcadeCue?.($event.name, $event.index)"
          @close="vipCollections = vipCollections.filter((item) => item.serial !== reward.serial)"
        />
        <TownRaidNotice
          v-if="raidNotice"
          :key="raidNotice.id"
          :coins="raidNotice.loss"
          :kind="eventKind(raidNotice)"
          :bounty="raidNotice.bounty ?? 0"
          :defended="raidNotice.outcome === 'protected'"
          :reduced-motion="settings.reducedMotion"
          @protect="
            inspectBuilding(
              civicIncident(eventKind(raidNotice))
                ? 'fireStation'
                : town.buildings.sheriff <= town.buildings.bank
                  ? 'sheriff'
                  : 'bank',
            );
            raidNotice = null;
          "
          @close="raidNotice = null"
        />
        <TownTabBar
          v-if="!playingRaid && !eraPlaying && !openingPresentation"
          :current="currentTab"
          :build-count="directoryPlots.length"
          :build-nudge="buildNudge"
          :mine-label="mineLabel"
          :simple="!!tutorial"
          @select="openTab"
          @height="tabHeight = $event"
        />
        <span class="town-sr-only" role="status">{{ t(announcement) }}</span>
      </div>
    </section>
    <TownDialog
      v-if="active && dialogMode"
      :key="tabSheet ? 'sheet' : 'dialog'"
      :sheet="tabSheet"
      :title="dialogTitle"
      :close-label="dialogCloseLabel"
      @close="closeDialog"
    >
      <TownProjects v-if="dialogMode === 'projects'" :town="town" @inspect="inspectBuilding" />
      <template v-else-if="dialogMode === 'story'">
        <TownGuestbook
          :town-id="visitorTownId"
          :snapshot="visitorSnapshot"
          :error="visitorError"
          :era="town.era"
          :unshared="!!visitorTownId && cloudAccount?.shared.value === false"
          can-find
          @find="findVisitor"
          @share="cloudAccount.openSharing()"
        />
        <section class="town-story-stats" :aria-label="t('Village overview')">
          <h2>{{ t('Village overview') }}</h2>
          <dl>
            <div v-for="stat in villageStats" :key="stat.id" :data-town-stat="stat.id">
              <dt>
                <img
                  v-if="stat.id === 'hammers'"
                  src="/art/rewards/builder-hammer.svg"
                  alt=""
                /><TownIcon v-else :name="stat.icon" />{{ stat.label }}
              </dt>
              <dd>
                <strong>{{ stat.value }}</strong
                ><small v-if="stat.detail">{{ stat.detail }}</small>
                <meter
                  v-if="stat.id === 'happiness'"
                  :value="needs.happiness"
                  min="0"
                  max="100"
                  :aria-label="t('Village happiness')"
                />
              </dd>
            </div>
          </dl>
        </section>
        <div class="town-journal-content">
          <p class="town-kicker">{{ t(moment.speaker) }}</p>
          <h2>{{ t(moment.title) }}</h2>
          <p>{{ t(moment.text) }}</p>
          <section v-if="residents" class="town-raid-report">
            <div>
              <h3>
                {{
                  t(
                    event
                      ? banditStory.title
                      : town.era === 'frontier'
                        ? 'Eyes on the dusty trail'
                        : eventHeading({ kind: eraEventKind(town.era) }),
                  )
                }}
              </h3>
              <p>
                {{
                  t(
                    event
                      ? banditStory.text
                      : civicIncident(eraEventKind(town.era))
                        ? 'Workshop fires can cost cleanup coins. Upgrade the fire station; no building can be destroyed.'
                        : town.era === 'river-rail'
                          ? 'Cargo thieves may visit the freight yard. The police and bank protect your savings.'
                          : 'As the town grows, larger gangs may ride in. Build the bank and sheriff to protect your savings.',
                  )
                }}
              </p>
              <small>{{
                t(
                  town.era === 'frontier'
                    ? 'Gang: {gang} riders · Savings protected: {protection}%'
                    : 'Savings protected: {protection}%',
                  {
                    gang: gangSize(town),
                    protection: Math.round(raidProtection(town) * 100),
                  },
                )
              }}</small>
              <p>
                {{
                  t(
                    'Events arrive unpredictably, {min}–{max} completed puzzles apart. Never while you are away. Your last 50 coins are always safe.',
                    { min: raidIntervalRange(town)[0], max: raidIntervalRange(town)[1] },
                  )
                }}
              </p>
            </div>
            <button
              v-if="event"
              class="town-secondary"
              :disabled="!!playingRaid"
              @click="replayRaid"
            >
              {{ t('Watch the last event again') }}
            </button>
            <button
              class="town-secondary"
              @click="
                inspectBuilding(civicIncident(eraEventKind(town.era)) ? 'fireStation' : 'sheriff')
              "
            >
              {{
                t(
                  civicIncident(eraEventKind(town.era))
                    ? 'Visit the fire station'
                    : 'Visit the sheriff',
                )
              }}
            </button>
          </section>
        </div>
        <section
          v-if="greatDays.length"
          class="town-story-letters town-great-days"
          aria-labelledby="town-great-days-heading"
        >
          <h2 id="town-great-days-heading">{{ t('Great days of New Hollow') }}</h2>
          <ul>
            <li v-for="scene in greatDays" :key="scene.id">
              <p>{{ t(scene.title) }}</p>
              <button
                class="town-secondary"
                :aria-label="t('Watch again: {scene}', { scene: t(scene.title) })"
                :disabled="!!playingRaid"
                @click="replayGreatDay(scene)"
              >
                {{ t('Watch again') }}
              </button>
            </li>
          </ul>
        </section>
        <section
          v-if="valleyLetters.length"
          class="town-story-letters"
          aria-labelledby="town-valley-letters-heading"
        >
          <h2 id="town-valley-letters-heading">{{ t('Letters from the valley') }}</h2>
          <ul>
            <li v-for="letter in valleyLetters" :key="letter.id" :data-moon-letter="letter.id">
              <small>{{ t(letter.from) }}</small>
              <p>{{ t(letter.text) }}</p>
            </li>
          </ul>
        </section>
        <section
          v-if="newHollowLetters.length"
          class="town-story-letters"
          aria-labelledby="town-letters-heading"
        >
          <h2 id="town-letters-heading">{{ t('Letters from New Hollow') }}</h2>
          <ul>
            <li v-for="letter in newHollowLetters" :key="letter.id" :data-moon-letter="letter.id">
              <small>{{ t(letter.from ?? BUILDING_BY_ID[letter.id].shortName) }}</small>
              <p>{{ t(letter.text) }}</p>
            </li>
          </ul>
        </section>
      </template>
      <template v-else-if="dialogMode === 'build'">
        <p class="town-kicker">
          {{ t(ERA_BY_ID[town.era].label) }} · {{ t('Current era available') }}
        </p>
        <TownNextStep
          class="town-build-next"
          :town="eventTown"
          :hammers="campaign.builderHammers"
          @select="selectBuilding"
          @inspect="inspectBuilding"
          @build-free="buildFree"
          @mine="goMining"
          @advance-era="beginEra"
        />
        <!-- An open era gate is the next step; TownNextStep above offers it. -->
        <p v-if="!directoryPlots.length && !gate.available" class="town-build-empty" role="status">
          {{
            t(
              townBuilt
                ? 'Every building is built. Monuments and commissions are optional.'
                : 'No purchases available. Earn coins in the mine or finish your current construction.',
            )
          }}
        </p>
        <section class="town-building-list" :aria-label="t('Available buildings')">
          <TownBuildRow
            v-for="place in buildList"
            :key="place.id"
            :place="place"
            :town="town"
            @select="selectParcel"
          />
        </section>
        <button
          v-if="buildList.length < directoryPlots.length"
          class="town-secondary town-show-all"
          @click="showAllPlots = true"
        >
          {{ t('Show all buildings ({count})', { count: directoryPlots.length }) }}
        </button>
        <section
          v-if="monumentSites.length && !tutorial"
          class="town-monument-list"
          aria-labelledby="town-monuments-heading"
        >
          <h3 id="town-monuments-heading">
            <TownIcon name="monument" />{{ t('Monuments') }}<small>{{ t('Optional') }}</small>
          </h3>
          <p class="town-directory-hint">
            {{
              t(
                'Monument sites open as the town grows. Choose each monument whenever you like: the choice is permanent, and monuments never affect era progress.',
              )
            }}
          </p>
          <div class="town-building-list">
            <button
              v-for="site in hereFirst(monumentSites)"
              :key="site.id"
              @click="openMonument(site.id)"
            >
              <span class="building-list-dot" :style="{ background: site.colour }"></span>
              <span
                >{{ t(site.name) }}<small>{{ site.status }}</small></span
              >
              <span v-if="site.price" class="town-plot-price">
                <TownIcon :name="site.icon" />{{
                  site.from ? t('from {coins}', { coins: number(site.price) }) : number(site.price)
                }}
              </span>
              <span v-else class="town-plot-price"><TownIcon name="check" /></span>
            </button>
          </div>
          <p v-if="nextMonumentSite" class="town-directory-hint">
            {{
              t(
                {
                  sites: 'Next monument site: {site}, opening once you commission {sites}.',
                  building: 'Next monument site: {site}, opening at {building} level {level}.',
                  era: 'Next monument site: {site}, opening in {era}.',
                }[monumentOpening(nextMonumentSite).kind],
                { site: t(nextMonumentSite.label), ...monumentOpening(nextMonumentSite) },
              )
            }}
          </p>
        </section>
        <p v-if="town.era === 'industrial'" class="town-service">
          {{
            t(
              'First Lights: finish every new building and modernize every existing plot to complete this era. Build the power house to unlock electric modernization.',
            )
          }}
        </p>
        <p v-if="town.era === 'frontier'">
          {{ t('The east-bank district and railway station open in the River & Rail era.') }}
        </p>
        <details class="town-service town-build-rules">
          <summary>{{ t('How building works') }}</summary>
          <p class="town-directory-hint">
            {{
              t(
                'Select a row to finish construction or buy with the coins or hammer shown. This list stays open. Collect resources by tapping buildings in the town.',
              )
            }}
          </p>
          <p class="town-directory-hint">
            {{
              t(
                'Finish upgrading each well, farm or house to level 2 to unlock the next plot of its type. Farm II must reach level 2 before Farm III, and the same rule applies to extra houses. Other buildings have one plot each.',
              )
            }}
          </p>
          <p class="town-service">
            {{
              t(
                isCityEra(town.era)
                  ? 'Every city building has 3 levels. Existing services stay open during modernization.'
                  : town.era === 'motor-age'
                    ? 'Every Motor Age building has 3 levels. Each construction takes at most 2 mining runs.'
                    : town.era === 'industrial'
                      ? 'Every Industrial building has 3 levels. Finish all upgrades to complete the era.'
                      : town.era === 'river-rail'
                        ? 'Every River & Rail building has 3 levels. Each construction takes at most 2 mining runs.'
                        : 'Every Frontier building finishes at level 3 with its full benefits.',
              )
            }}
          </p>
        </details>
        <details class="town-service">
          <summary>{{ t('All current-era plots') }}</summary>
          <section class="town-building-list" :aria-label="t('All current-era plots')">
            <button
              v-for="place in hereFirst(currentEraPlots)"
              :key="place.id"
              @click="
                constructionReady(town.projects[place.id])
                  ? finishBuilding(place.id, true)
                  : inspectBuilding(place.id)
              "
            >
              <span>{{ t(place.shortName) }}</span>
              <small>{{
                t(
                  constructionReady(town.projects[place.id])
                    ? 'Ready to finish'
                    : town.projects[place.id]
                      ? 'Under construction'
                      : !offers.get(place.id)
                        ? 'Current era complete'
                        : plotStatus(place),
                )
              }}</small>
            </button>
          </section>
        </details>
      </template>
      <TownPersonalise
        v-else-if="dialogMode === 'personalise'"
        :town="town"
        :honours="campaign.honours"
        :received="personalDistinctions"
        :commit="savePersonalisation"
        @preview="personalCommands = $event"
        @focus="focusPersonalBuilding"
        @saved="closeDialog"
      />
      <TownMonumentSite
        v-else-if="dialogMode === 'monument'"
        :id="monumentSite"
        :key="monumentSite"
        :town="town"
        :commit="buildMonument"
        @preview="monumentPreview = $event ? { id: monumentSite, choice: $event } : null"
        @unveil="unveilMonument"
        @replay="replayUnveiling"
      />
      <TownMoreMenu
        v-else-if="dialogMode === 'more'"
        :can-replay="campaign.hasMuseum"
        :shared-towns="!!cloudAccount?.signedIn.value"
        :muted="muted"
        :honours="honourMenu"
        @projects="dialogMode = 'projects'"
        @museum="visitMuseum"
        @honours="openHonours"
        @supplies="inspectBuilding('armory')"
        @shared="openSharedTowns"
        @tour="openTour"
        @settings="openSettings"
        @mute="settings.toggleMute()"
        @home="leaveForHome"
      />
      <TownBuildingDetails
        v-else
        :key="selected"
        :id="selected"
        :town="eventTown"
        :hammers="campaign.builderHammers"
        :bonus-limit="campaign.bonusLimit"
        :powers="campaign.powers"
        :last-income="campaign.lastSaloonIncome"
        :sell-moonstones="campaign.sellMoonstones"
        @collect-moonstones="collectMoonstones"
        @build="startWork"
        @hammer="useHammer"
        @finish="finishBuilding(selected)"
        @ring-bell="ringBell"
        @advance-era="beginEra"
        @select="inspectBuilding"
        @museum="visitMuseum"
        @mine="goMining"
      />
    </TownDialog>
    <TownTour
      v-if="active && tourOpen"
      :level="campaign.nextLevel"
      :era="campaign.town.era"
      @close="tourOpen = false"
      @build="
        tourOpen = false;
        selectBuilding(goal?.id ?? 'well');
      "
    />
    <TownCoach
      v-if="coaching"
      ref="coach"
      :step="tutorial"
      :card="dialogMode === 'building' ? selected : ''"
      :sheet-open="!!dialogMode"
      :bottom="tabHeight"
      @locate="townScene?.focusPlace($event)"
      @skip="campaign.finishTownTour()"
    />
    <TownMuseum
      v-if="active && museumOpen && campaign.canReplay"
      @close="closeMuseum"
      @replay="$emit('replay', $event)"
      @continuous="$emit('continuous', $event)"
    />
    <HonourCollection
      v-if="collectionOpen"
      :family-id="honourRequests.collection.familyId"
      links
      @close="honours.closeCollection()"
      @inspect="inspectFromHonour"
    />
    <TownDialog
      v-if="firstLightsOpen"
      :title="t('First Lights in Prospect Hollow')"
      close-label="Continue building"
      @close="campaign.acknowledgeFirstLights()"
    >
      <div class="town-first-lights">
        <svg viewBox="0 0 320 145" aria-hidden="true">
          <rect width="320" height="145" rx="16" fill="#294c49" />
          <path d="M0 116H320" stroke="#9aa88b" stroke-width="3" />
          <g v-for="x in [60, 160, 260]" :key="x" :transform="`translate(${x} 0)`">
            <circle cy="49" r="30" fill="#f7d782" opacity=".15" />
            <path d="M0 116V57" stroke="#c9c7a3" stroke-width="5" />
            <circle cy="47" r="12" fill="#ffecae" />
          </g>
        </svg>
        <h2>{{ t('The lights are on.') }}</h2>
        <p>
          {{
            t(
              'From the fountain to the station, warm electric globes welcome the evening. Your power house is ready, and every landmark can now take its next step.',
            )
          }}
        </p>
        <p>
          {{ t('Electricity needs no fuel or upkeep. The town stays bright whenever you return.') }}
        </p>
        <button class="town-primary" @click="campaign.acknowledgeFirstLights()">
          {{ t('Continue building') }}
        </button>
      </div>
    </TownDialog>
    <TownPresentationCinematic
      v-if="active && openingPresentation && presentationReady"
      :key="monumentShow?.serial ?? openingPresentation.id"
      :definition="openingPresentation"
      :ready="presentationReady"
      :reduced-motion="settings.reducedMotion || presentationFallback"
      :paused="paused || settings.isSettingsOpen || mineEntryPending"
      @frame="townScene?.presentationFrame($event)"
      @complete="completePresentation"
    />
    <TownEraCinematic
      v-if="eraPlaying"
      :era-id="town.era"
      :ready="eraReady"
      :paused="paused || settings.isSettingsOpen || mineEntryPending"
      :reduced-motion="settings.reducedMotion || eraFallback"
      @reveal="eraRevealed = true"
      @frame="townScene?.cinematicFrame($event)"
      @complete="completeEraCinematic"
      @sound="playEraSound"
      @silence="stopEraSound"
    />
  </main>
</template>
<script setup>
import TownSettlementNotice from './TownSettlementNotice.vue';
import {
  acknowledgementKey,
  eraSettlement,
  eventSettlement,
  placeSettlement,
  presentedTown,
  townEventStage,
} from '../../game/town/TownEventSettlement';
import { HOME_SETTLEMENT, settlementId } from '../../data/settlements';
import { TOWN_PRESENTATIONS } from '../../data/townPresentations';
import TownPersonalise from './TownPersonalise.vue';
import TownMonumentSite from './TownMonumentSite.vue';
import {
  AREA_BY_ID,
  LANDMARK_BY_ID,
  PERSONAL_AREAS,
  areaChoice,
  areaMaximum,
  areaStage,
  areaUnlocked,
  landmarkOffer,
  landmarkPrice,
  landmarkPayment,
  monumentWork,
  nextAreaToOpen,
} from '../../data/townLandmarks';
import { personaliseTown } from '../../data/townPersonalisation';
import { CREST_EMBLEM_IDS } from '../../data/townCrests';
import { performanceMark } from '../../game/PresentationWork';
import { isCityEra } from '../../data/city';
import TownProjects from './TownProjects.vue';
import TownGuestbook from './TownGuestbook.vue';
import TownVisitorNotice from './TownVisitorNotice.vue';
import { useTownVisitors } from '../../composables/useTownVisitors';
import TownPresentationCinematic from './TownPresentationCinematic.vue';
import {
  monumentPresentation,
  pendingPresentation,
  replayablePresentations,
} from '../../data/townPresentations';

import { motorTraffic, modernTransport } from '../../game/town/TownEvolution';
import { civicIncident } from '../../data/townEvents';
import { computed, inject, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue';
import { t, number } from '../../i18n';
import { BUILDINGS, BUILDING_BY_ID, BANDIT_EVENT, INITIAL_STORY } from '../../data/town';
import {
  eventKind,
  eraEventKind,
  eventHeading,
  incidentStory,
  CARETAKER,
  incidentPhase,
} from '../../data/townEvents';
import { ERA_BY_ID } from '../../data/eras';
import { eraGate, plotInEra } from '../../game/town/TownEras';
import {
  buildingStatus,
  monumentOpening,
  monumentStatus,
} from '../../game/town/TownBuildingFeedback';
import {
  availableParcels,
  parcelAction,
  constructionReady,
  saloonIncomeRate,
  saloonHappinessBonus,
  canRingTownBell,
  gangSize,
  raidProtection,
  raidIntervalRange,
} from '../../game/town/TownRules';
import { visitorShare } from '../../game/town/TownNeeds';
import { useGameStore } from '../../stores/gameStore';
import { useCampaignStore } from '../../stores/campaignStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { HAMMER_CAPACITY } from '../../data/rewards';
import TownMuseum from './TownMuseum.vue';
import TownTour from './TownTour.vue';
import TownCoach from './TownCoach.vue';
import { TOWN_PROJECTS } from '../../data/townProjects';
import { townProjects } from '../../game/town/TownProjects';
import { villageTutorial } from '../../data/guidance';
import SaveStatusPill from '../SaveStatusPill.vue';
import { useTownAudio } from '../../composables/useTownAudio';
import TownScene from './TownScene.vue';
import TownEraCinematic from './TownEraCinematic.vue';
import TownDialog from './TownDialog.vue';
import TownBuildingDetails from './TownBuildingDetails.vue';
import TownIcon from './TownIcon.vue';
import TownRaidNotice from './TownRaidNotice.vue';
import TownResourceCollection from './TownResourceCollection.vue';
import TownMoonstoneBalance from './TownMoonstoneBalance.vue';
import { commissionFor, commissionLetters, commissionStatus } from '../../data/commissions';
import { moonLetters } from '../../data/moonSettlement';
import { signalLetters } from '../../data/quietSignal';
import { starwardLetters } from '../../data/starward';
import TownCommissionGoal from './TownCommissionGoal.vue';
import TownNextStep from './TownNextStep.vue';
import TownBuildRow from './TownBuildRow.vue';
import TownTabBar from './TownTabBar.vue';
import TownMoreMenu from './TownMoreMenu.vue';
import TownDefenseStatus from './TownDefenseStatus.vue';
import { useHonourNavigation } from '../../composables/useHonourNavigation';
import { asyncGameDialog } from '../../services/asyncGameView';
import { honourSummary } from '../honours/honourDisplay';
import { usePlayerDistinctions } from '../../composables/usePlayerDistinctions';
const HonourCollection = asyncGameDialog(
  () => import('../honours/HonourCollection.vue'),
  'Town Honours',
);

const props = defineProps({
  mineEntryPending: Boolean,
  openMuseum: Boolean,
  active: { type: Boolean, default: true },
});
const emit = defineEmits(['mine', 'replay', 'continuous', 'museum-change', 'home']);
const campaign = useCampaignStore(),
  settings = useSettingsStore();
// Provided by CloudRoot; absent when the village renders without account support.
const cloudAccount = inject('cloudAccount', null);
const cancelPuzzle = inject('cancelPuzzle', () => {});
const game = useGameStore();
const town = computed(() => campaign.town);
// Saved events as the screen presents them: one whose acknowledgement could not be saved
// this session counts as seen, so its cinematic or dialog never traps the player.
const eventTown = computed(() => presentedTown(town.value, campaign.heldAcknowledgements));
const {
  townId: visitorTownId,
  snapshot: visitorSnapshot,
  error: visitorError,
  present: liveVisitors,
  notice: visitorNotice,
  dismissNotice: dismissVisitorNotice,
  enqueue: enqueueVisitorNotice,
} = useTownVisitors(() => props.active, {
  collectSaloon: (at) => (campaign.readOnly ? null : campaign.collectSaloonForVisitor(at)),
  redeemFind: (id, find) => (campaign.readOnly ? null : campaign.redeemHiddenFind(id, find)),
  recordSocial: (counts) => !campaign.readOnly && campaign.recordTownSocial(counts),
});
async function findVisitor(id) {
  closeDialog();
  dismissVisitorNotice();
  await nextTick();
  if (!townScene.value?.findVisitor(id)) enqueueVisitorNotice([{ kind: 'unavailable' }]);
}
const tourOpen = ref(false),
  // The village always fills the screen while it is the active view.
  fullscreen = ref(false),
  mapFrame = ref(null);
let previousOverflow;
watch(fullscreen, (open) => {
  if (open) {
    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  } else document.body.style.overflow = previousOverflow ?? '';
});

// The tab bar: Village, Build (available plots), Mine, Story and More.
const currentTab = computed(
  () =>
    ({
      personalise: 'personalise',
      build: 'build',
      story: 'story',
      more: 'more',
      projects: 'more',
    })[dialogMode.value] ?? 'village',
);
const mineLabel = computed(() =>
  campaign.newLevelsLeft
    ? t('Mine · {level}', { level: campaign.nextLevel })
    : t(campaign.hasMuseum ? 'Museum' : 'Play again'),
);
// A new town follows the tutorial; outside it, an empty town and finished constructions
// are pointed to Build.
const tutorial = computed(() => villageTutorial(campaign));
const buildNudge = computed(
  () =>
    !tutorial.value &&
    (!Object.values(town.value.buildings).some(Boolean) ||
      Object.values(town.value.projects).some(constructionReady)),
);
const muted = computed(() => settings.musicVolume === 0 && settings.sfxVolume === 0);
// While the tab bar shows, every village panel opens as a sheet above it, so the
// tabs keep working; during raids and cinematics panels are modal.
const tabHeight = ref(0);
const tabSheet = computed(() => tabHeight.value > 0);
function openTab(tab) {
  if (tab !== 'mine') cancelPuzzle();
  // The tutorial ends by showing where the next step always waits.
  if (tab === 'build' && tutorial.value?.id === 'next') campaign.finishTownTour();
  if (tab === 'mine') goMining();
  // Tapping the open tab again closes its panel.
  else if (tab !== 'village' && currentTab.value === tab) closeDialog();
  else if (tab !== 'village') {
    museumOpen.value = false;
    dialogMode.value = tab;
    // Sheets share one panel; each tab starts at its top.
    nextTick(() => document.querySelector('.town-dialog')?.scrollTo({ top: 0 }));
  } else if (dialogMode.value || museumOpen.value) {
    // Village closes whatever is open; on the map it brings the camera home.
    closeDialog();
    museumOpen.value = false;
  } else townScene.value?.resetView();
}
function openTour() {
  closeDialog();
  tourOpen.value = true;
}
function openSettings() {
  closeDialog();
  settings.toggleSettings(true);
}
function openSharedTowns() {
  closeDialog();
  cloudAccount?.openCommunity();
}
function leaveForHome() {
  closeDialog();
  emit('home');
}

// The town's offers, needs and next goal, computed once in the campaign store and shared
// with the map, the Build tab and its next step.
const offers = computed(() => campaign.townOffers);
const needs = computed(() => campaign.townNeeds);
// Happy visitors still stay away while the town has no spare water or food.
const supplyLimitsVisitors = computed(
  () =>
    needs.value.visitors <
    Math.floor(needs.value.visitorPlaces * visitorShare(needs.value.happiness)),
);
const residents = computed(() => needs.value.residents);
const visitors = computed(() => needs.value.visitors);
const people = computed(() => needs.value.population);
// Supplies against everyone the town can hold; a shortage names how many go without.
const supplyNote = (supply) =>
  supply < needs.value.demand
    ? t('{supply}/{demand} people · short by {missing}', {
        supply,
        demand: needs.value.demand,
        missing: needs.value.demand - supply,
      })
    : t('{supply}/{demand} people', { supply, demand: needs.value.demand });
// Water, food and happiness, always on the map.
const needChips = computed(() => campaign.needChips.filter((chip) => chip.map));
const incomeRate = computed(() => saloonIncomeRate(town.value));
const activeProjects = computed(() => Object.values(town.value.projects));
const goal = computed(() => campaign.townGoal);
const gate = computed(() => eraGate(eventTown.value));
const directoryPlots = computed(() =>
  availableParcels(town.value, campaign.builderHammers, campaign.openOffers),
);
// Nothing left to buy because everything stands, rather than for want of coins: the same
// test as the next step's "Your village is complete".
const townBuilt = computed(
  () => !goal.value && !gate.value.available && !activeProjects.value.length,
);
// During the tutorial Build lists only the next building and finished constructions, so a
// new player meets one clear choice instead of a column of free plots.
const showAllPlots = ref(false);
// After the tutorial, the next starter project and its builder hammer stay on screen as a
// near-term goal: the one the player follows, otherwise the first unfinished one.
const projectGoal = computed(() => {
  if (tutorial.value) return null;
  const open = townProjects(town.value).filter((project) => project.hammers && !project.complete);
  return open.find((project) => project.id === campaign.townProjectFocus) ?? open[0] ?? null;
});
// The commission the player should see first: the map's pill and its announcement.
const commissionGoal = computed(() =>
  tutorial.value ? null : (commissionStatus(town.value)[0] ?? null),
);
watch(
  () => (commissionGoal.value?.state === 'request' ? commissionGoal.value.site : null),
  (site) => {
    if (site)
      announcement.value = t('A new commission has arrived: {site}.', {
        site: t(AREA_BY_ID[site].label),
      });
  },
);
// Build lists the settlement on screen first (the valley or New Hollow), in the same
// order and with the same tap that buys, finishes or opens a place in both. Each row
// carries its place's settlement (settlements.js).
const hereFirst = (places) =>
  places
    .map((place, n) => [settlementId(place) === settlement.value ? 0 : 1, n, place])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map(([, , place]) => place);
const buildList = computed(() => {
  const next = tutorial.value?.target.plot ?? goal.value?.id;
  return hereFirst(
    tutorial.value && !showAllPlots.value
      ? directoryPlots.value.filter((place) => place.ready || place.id === next)
      : directoryPlots.value,
  );
});
const townScene = ref(null);
const coach = ref(null);
const coachBubble = () => coach.value?.height() ?? 0;
const settlement = ref(HOME_SETTLEMENT);
const eraRevealed = ref(false);
const eraReady = ref(false);
const eraFallback = ref(false);
const personalCommands = ref([]);
function focusPersonalBuilding(id) {
  if (BUILDING_BY_ID[id]) selected.value = id;
  nextTick(() => townScene.value?.focusPlace(id));
}
function savePersonalisation(commands) {
  return campaign.personalise(commands, personalDistinctions.value);
}
// A tap on the valley or one of its labels opens the card of a place the player can
// already see, so the camera stays where they left it. Lists, notices and links that
// name a place still take the camera there.
const KEEP_CAMERA = false;
// Monument sites open from the map or the Build list.
const monumentSite = ref(PERSONAL_AREAS[0].id),
  monumentPreview = ref(null);
function openMonument(id, locate = true) {
  if (!AREA_BY_ID[id]) return;
  museumOpen.value = false;
  monumentSite.value = id;
  dialogMode.value = 'monument';
  nextTick(() => {
    document.querySelector('.town-dialog')?.scrollTo({ top: 0 });
    if (locate !== KEEP_CAMERA) townScene.value?.focusPlace(id);
  });
}
function buildMonument(command) {
  monumentPreview.value = null;
  if (!campaign.personalise([command], personalDistinctions.value)) return false;
  game.audioManager?.playArcadeCue?.('coin');
  const name = t(LANDMARK_BY_ID[command.value].label);
  const work = monumentWork(town.value, AREA_BY_ID[command.id]);
  announcement.value = t(
    work?.required === 1
      ? 'Work on the {monument} has begun: one puzzle to go.'
      : 'Work on the {monument} has begun: {count} puzzles to go.',
    { monument: name, count: work?.required ?? 0 },
  );
  // Starting work leaves the camera where it is, as for any building.
  return true;
}
// A finished monument level is unveiled by the player: the scaffolding comes down
// in its cinematic, which the monument's card can replay at any time.
const monumentShow = ref(null);
let monumentShows = 0;
function showMonument(id, level) {
  const definition = monumentPresentation(id, areaChoice(town.value, AREA_BY_ID[id]), level);
  if (definition) monumentShow.value = { definition, serial: `monument-${++monumentShows}` };
}
function unveilMonument(id) {
  const work = monumentWork(town.value, AREA_BY_ID[id]);
  if (!work || !campaign.unveilMonument(id, work.level)) return;
  announcement.value = t('The {monument} is unveiled!', {
    monument: t(LANDMARK_BY_ID[areaChoice(town.value, AREA_BY_ID[id])].label),
  });
  showMonument(id, work.level);
}
function replayUnveiling(id) {
  const area = AREA_BY_ID[id];
  if (area && !monumentWork(town.value, area))
    showMonument(id, Math.min(areaStage(town.value, area), areaMaximum(town.value, area)));
}
// A milestone already seen plays again from the Story tab, on its own settlement's map. It
// touches no receipt: like a replayed unveiling, it is only shown.
const greatDays = computed(() => replayablePresentations(eventTown.value));
function replayGreatDay(definition) {
  closeDialog();
  monumentShow.value = { definition: { ...definition }, serial: `replay-${++monumentShows}` };
  nextTick(() => townScene.value?.showSettlement(eventSettlement(definition)));
}
const monumentSites = computed(() =>
  [
    ...PERSONAL_AREAS.filter((area) => commissionFor(area.id)),
    ...PERSONAL_AREAS.filter((area) => !commissionFor(area.id)),
  ]
    .filter((area) => areaUnlocked(town.value, area))
    .map((area) => {
      const choice = areaChoice(town.value, area);
      if (!choice) {
        const prices = area.choices.map((id) => landmarkPrice(area, id, 1));
        return {
          id: area.id,
          settlement: area.settlement,
          name: area.label,
          icon: landmarkPayment(town.value, area, 0).icon,
          colour: '#c9a35a',
          status: monumentStatus(town.value, area.id, { context: 'list' }).text,
          price: Math.min(...prices),
          from: new Set(prices).size > 1,
        };
      }
      const upgrade = landmarkOffer(town.value, area, choice);
      return {
        id: area.id,
        settlement: area.settlement,
        name: LANDMARK_BY_ID[choice].label,
        icon: landmarkPayment(town.value, area, 0).icon,
        colour: LANDMARK_BY_ID[choice].colour,
        // The site's shared status, as its card and the Moon's labels read it.
        status: monumentStatus(town.value, area.id, { context: 'list' }).text,
        price: upgrade?.price ?? 0,
        from: false,
      };
    }),
);
// Each Moon building sends one letter home; the Story tab keeps them.
// New Hollow's letters, then the Far Rim's, the harbour's and the Vale's story as it unfolds.
const newHollowLetters = computed(() => [
  ...moonLetters(town.value),
  ...signalLetters(town.value),
  ...starwardLetters(town.value),
]);
const valleyLetters = computed(() => commissionLetters(town.value, HOME_SETTLEMENT));
// The Build tab names the locked site that opens soonest.
const nextMonumentSite = computed(() => nextAreaToOpen(town.value));
const sceneTown = computed(() => {
  const earned = [
    ...Object.keys(campaign.honours.earned),
    ...Object.keys(personalDistinctions.value),
  ];
  let preview = personalCommands.value.reduce(
    (value, command) => personaliseTown(value, command, CREST_EMBLEM_IDS, earned) ?? value,
    eventTown.value,
  );
  // A design being considered for an open monument site stands there before it is bought.
  const site = monumentPreview.value;
  if (site && AREA_BY_ID[site.id] && !areaChoice(preview, AREA_BY_ID[site.id]))
    preview = {
      ...preview,
      personalisation: {
        ...preview.personalisation,
        areas: { ...preview.personalisation?.areas, [site.id]: [site.choice] },
        areaLevels: { ...preview.personalisation?.areaLevels, [site.id]: 1 },
      },
    };
  return {
    ...preview,
    displayHonours: campaign.honours,
    displayDistinctions: personalDistinctions.value,
    ...(eventTown.value.transition?.pending && !eraRevealed.value
      ? { era: town.value.transition.from }
      : {}),
  };
});
// The scene reads the town's shared offers and next goal. Until an era's reveal it still
// shows the previous era, so it derives its own for that town.
const sceneGuidance = computed(() =>
  sceneTown.value.era === town.value.era
    ? { offers: campaign.openOffers, goal: campaign.townGoal }
    : null,
);
watch(
  () => town.value.transition?.id,
  () => {
    eraRevealed.value = false;
    eraReady.value = false;
  },
);
function beginEra() {
  if (activeRaid.value || !campaign.advanceEra(town.value.era)) return;
  closeDialog();
  fullscreen.value = true;
  eraRevealed.value = false;
}
let cancelEraSound = () => {};
function stopEraSound() {
  cancelEraSound();
  cancelEraSound = () => {};
}
function playEraSound(cue) {
  stopEraSound();
  cancelEraSound = game.audioManager?.playArcadeCue?.(cue) ?? (() => {});
}
// The settlement an era built entirely elsewhere hands over to once its cinematic ends. The
// scene leaves the valley only after this update, when it no longer plays the cinematic,
// and not while a valley presentation queued behind it plays; it is held until then.
const eraHandoff = ref(null);
function completeEraCinematic() {
  eraRevealed.value = true;
  const transition = town.value.transition;
  if (
    !campaign.acknowledgeEra() &&
    !campaign.heldAcknowledgements.includes(acknowledgementKey.era(transition))
  )
    return;
  eraHandoff.value = eraSettlement(town.value.era) ?? null;
  nextTick(handOffEra);
}
async function handOffEra() {
  const away = eraHandoff.value;
  // Away from the village (Back, an account dialog), no presentation is staged: it waits.
  if (!props.active) return;
  if (away && !eraPlaying.value) townScene.value?.showSettlement(away);
  // The scene reports the map it shows after its own update.
  await nextTick();
  // Held only for a presentation; any other refusal drops it, so it never moves the map later.
  if (away && settlement.value !== away && openingPresentation.value) return;
  eraHandoff.value = null;
  // Focus the map on screen: a settlement's map, which covers the valley's, takes it on its
  // canvas or, drawn without WebGL, on its first button.
  const shownMap = away ? mapFrame.value?.querySelector('.town-moon-view') : null;
  const target = shownMap
    ? shownMap.querySelector('canvas, button')
    : mapFrame.value?.querySelector('canvas');
  target?.focus({ preventScroll: true });
}
// The one-second collection clock. Only its readers (cooldown checks in the scene and
// building card) re-render each second; this view sees derived values that rarely change.
const collectionNow = ref(Date.now());
provide('townClock', collectionNow);
const forgeCollectible = computed(() => campaign.canCollectForge(collectionNow.value));
let collectionClock;
const currentEraPlots = computed(() => BUILDINGS.filter(({ id }) => plotInEra(town.value, id)));
const built = computed(
  () => currentEraPlots.value.filter(({ id }) => town.value.buildings[id]).length,
);
// Panel headings; building cards and the village summary read 'Your town'.
const DIALOG_TITLES = {
  projects: 'Town projects',
  story: 'Village story',
  personalise: 'Personalise your town',
  monument: 'Monument site',
  more: 'More',
};
// Each panel's close button names the panel it closes.
const DIALOG_CLOSE_LABELS = {
  build: 'Close available plots',
  projects: 'Close town projects',
  story: 'Close village story',
  personalise: 'Close personalisation',
  monument: 'Close monument site',
  more: 'Close more options',
};
const dialogCloseLabel = computed(
  () => DIALOG_CLOSE_LABELS[dialogMode.value] ?? 'Close building details',
);
const dialogTitle = computed(() =>
  dialogMode.value === 'build'
    ? t('Available plots · {built}/{total} built', {
        built: built.value,
        total: currentEraPlots.value.length,
      })
    : t(
        dialogMode.value === 'monument' && commissionFor(monumentSite.value)
          ? 'Commission'
          : (DIALOG_TITLES[dialogMode.value] ?? 'Your town'),
      ),
);
const villageStats = computed(() => {
  const { water, food, happiness: happy } = needs.value;
  return [
    {
      id: 'era',
      icon: 'sun',
      label: t('Current era'),
      value: t(ERA_BY_ID[town.value.era].label),
      detail: t(ERA_BY_ID[town.value.era].yearLabel),
    },
    { id: 'mine', icon: 'mine', label: t('Mine level'), value: number(campaign.nextLevel) },
    {
      id: 'people',
      icon: 'people',
      label: t('Population'),
      value: number(people.value),
      detail: t('{residents} residents · {visitors} visitors', {
        residents: residents.value,
        visitors: visitors.value,
      }),
    },
    { id: 'coins', icon: 'coin', label: t('Town savings'), value: number(town.value.coins) },
    {
      id: 'water',
      icon: 'water',
      label: t('Water'),
      value: number(water),
      detail: supplyNote(water),
    },
    {
      id: 'food',
      icon: 'food',
      label: t('Food'),
      value: number(food),
      detail: supplyNote(food),
    },
    {
      id: 'happiness',
      icon: 'happiness',
      label: t('Happiness'),
      value: `${happy}%`,
      detail: t(
        supplyLimitsVisitors.value
          ? 'Saloon income +{bonus}% · {visitors} of {places} visitors come · not enough spare water or food'
          : 'Saloon income +{bonus}% · {visitors} of {places} visitors come',
        {
          bonus: number(saloonHappinessBonus(town.value)),
          visitors: visitors.value,
          places: needs.value.visitorPlaces,
        },
      ),
    },
    {
      id: 'saloon',
      icon: 'coin',
      label: t('Saloon'),
      value: t('{rate}/hour', { rate: incomeRate.value }),
      detail: t('Stored: {coins} coins', { coins: number(town.value.income.stored ?? 0) }),
    },
    {
      id: 'buildings',
      icon: 'home',
      label: t('Buildings'),
      value: `${built.value}/${currentEraPlots.value.length}`,
      detail: t('Active construction: {count}', { count: activeProjects.value.length }),
    },
    {
      id: 'hammers',
      label: t('Builder hammers'),
      value: `${campaign.builderHammers}/${HAMMER_CAPACITY}`,
    },
  ];
});
const selected = ref(goal.value?.id ?? 'home');
const museumOpen = ref(props.openMuseum && campaign.canReplay),
  dialogMode = ref('');
// Town Honours open over the village once no cinematic needs the screen. Elsewhere
// (town management, the home page) the app's honours host opens them without links.
const honours = useHonourNavigation();
const honourRequests = honours.requests;
const collectionOpen = computed(
  () =>
    props.active &&
    !!honourRequests.collection &&
    !eventTown.value.transition?.pending &&
    !openingPresentation.value,
);
// Whatever opens over the village while the mine waits for the cloud is where the player went.
watch([dialogMode, museumOpen, tourOpen, collectionOpen], cancelPuzzle, { flush: 'sync' });
const { unseen: unseenDistinctions, showcaseable: personalDistinctions } = usePlayerDistinctions({
  campaign,
});
// New player distinctions (Alpha Player, a new time step) light the same marker.
const honourMenu = computed(() => {
  const summary = honourSummary(campaign.honours);
  const fresh = summary.fresh + unseenDistinctions.value.length;
  return { ...summary, fresh: settings.honourNotices === 'off' ? 0 : fresh };
});
function openHonours() {
  closeDialog();
  honours.openCollection();
}
function inspectFromHonour(id) {
  honours.closeCollection();
  inspectBuilding(id);
}
// An honour's museum link closes the collection and opens the museum it filters.
watch(
  () => honourRequests.museum,
  (request) => {
    if (!request || !props.active) return;
    honours.closeCollection();
    if (campaign.canReplay) visitMuseum();
    else {
      honours.clearMuseumRequest();
      selectBuilding('museum');
    }
  },
);
function closeMuseum() {
  museumOpen.value = false;
  honours.clearMuseumRequest();
}
const firstLightsOpen = computed(
  () =>
    props.active &&
    settlement.value === HOME_SETTLEMENT &&
    town.value.era === 'industrial' &&
    town.value.buildings.powerHouse > 0 &&
    !eventTown.value.firstLightsSeen &&
    !eventTown.value.transition?.pending &&
    !dialogMode.value &&
    !museumOpen.value &&
    !collectionOpen.value &&
    !tourOpen.value &&
    !settings.isSettingsOpen &&
    !props.mineEntryPending,
);
const paused = ref(false),
  construction = ref(null),
  announcement = ref(''),
  latestMoment = ref(null);
const raidNotice = ref(null);
const collection = ref(null);
const vipCollections = ref([]);
let collectionSerial = 0;
const activeRaid = ref(null),
  raidPhase = ref('Riders on the ridge');
const presentationReady = ref(false);
const presentationFallback = ref(false);
// Selecting a presentation never consumes its saved receipt or applies rewards.
const eventStage = computed(() =>
  townEventStage({
    town: eventTown.value,
    settlement: settlement.value,
    active: props.active,
    raid: activeRaid.value,
    monument: monumentShow.value?.definition,
    definitions: TOWN_PRESENTATIONS,
    attention: [
      town.value.guestVip && !town.value.guestVip.seen
        ? { id: `guest-${town.value.guestVip.at}` }
        : null,
      town.value.era === 'industrial' &&
      town.value.buildings.powerHouse > 0 &&
      !eventTown.value.firstLightsSeen
        ? { id: 'first-lights' }
        : null,
    ],
  }),
);
const eraPlaying = computed(() => eventStage.value.era);
const playingRaid = computed(() => eventStage.value.raid);
const openingPresentation = computed(() => eventStage.value.presentation);
const waitingEvent = computed(() => eventStage.value.waiting);
// An era handoff held for a presentation follows once it ends (completeEraCinematic).
watch(
  [eraPlaying, openingPresentation, () => props.active],
  () => eraHandoff.value && handOffEra(),
  {
    flush: 'post',
  },
);
function watchWaitingEvent() {
  townScene.value?.showSettlement(waitingEvent.value?.settlement);
}

watch(
  openingPresentation,
  (definition) => {
    presentationReady.value = false;
    presentationFallback.value = false;
    if (definition) {
      closeDialog();
      museumOpen.value = false;
      fullscreen.value = true;
    }
  },
  { immediate: true },
);
function completePresentation() {
  if (openingPresentation.value === monumentShow.value?.definition) monumentShow.value = null;
  else if (openingPresentation.value)
    campaign.acknowledgePresentation(openingPresentation.value.id);
}
const cameraDistance = ref(55);
const { playRaidCue } = useTownAudio(() => ({
  active: props.active,
  cameraDistance: cameraDistance.value,
  population: people.value,
  construction:
    activeProjects.value.length > 0 ||
    PERSONAL_AREAS.some((area) => {
      const work = monumentWork(town.value, area);
      return work && !work.ready;
    }),
  // An unveiling and the Moon's milestones replace the village music with the fanfare.
  fanfare:
    openingPresentation.value?.id === 'monument-unveiling'
      ? monumentShow.value?.serial
      : openingPresentation.value?.fanfare
        ? openingPresentation.value.id
        : null,
  // Builds from the build list swap silently.
  buildCue: construction.value?.instant ? null : construction.value?.serial,
  stable: town.value.buildings.stable > 0 && !motorTraffic(town.value),
  river: true,
  railDepot: town.value.buildings.railDepot > 0 && !modernTransport(town.value, 'railDepot'),
  riverPort: town.value.buildings.riverPort > 0 && !modernTransport(town.value, 'riverPort'),
  // Every incident kind ducks the music and gets its own recorded cues.
  raid: playingRaid.value ? `${playingRaid.value.id}-${raidPhase.value}` : null,
  raidKind: playingRaid.value ? eventKind(playingRaid.value) : null,
  // Village panels pause the diorama, but its music and ambience keep playing.
  paused: !props.active || paused.value || eraPlaying.value || settlement.value !== HOME_SETTLEMENT,
}));
const event = computed(() => eventTown.value.events[BANDIT_EVENT]);
const readyRaidDefenses = computed(() =>
  activeRaid.value && !event.value?.seen
    ? (civicIncident(eventKind(event.value)) ? ['fireStation'] : ['sheriff', 'bank']).filter((id) =>
        constructionReady(town.value.projects[id]),
      )
    : [],
);
watch(
  event,
  (receipt) => {
    if (receipt && activeRaid.value?.id === receipt.id && !receipt.seen)
      activeRaid.value = { ...receipt };
  },
  { flush: 'sync' },
);
// Every incident kind, bandits included, closes with its own saved story.
const banditStory = computed(() => {
  if (!event.value) return null;
  const story = incidentStory(event.value);
  return { ...story, text: t(story.text, story.params) };
});
const moment = computed(
  () =>
    latestMoment.value ??
    (built.value
      ? {
          speaker: CARETAKER,
          title: activeProjects.value.length
            ? 'A little more with every puzzle.'
            : 'It’s good to have neighbors again.',
          text: activeProjects.value.length
            ? 'Each completed puzzle prepares every building in progress. Tap a ready building to open it.'
            : 'Choose what to build next. Families need a working well, a farm, and a home before they move in.',
        }
      : INITIAL_STORY),
);
watch(museumOpen, (open) => {
  if (props.active) emit('museum-change', open);
});
// The tutorial waits for raids, cinematics and full-screen panels to finish.
const coaching = computed(
  () =>
    props.active &&
    !!tutorial.value &&
    settlement.value === HOME_SETTLEMENT &&
    !activeRaid.value &&
    !eventTown.value.transition?.pending &&
    !openingPresentation.value &&
    !firstLightsOpen.value &&
    !tourOpen.value &&
    !museumOpen.value &&
    !collectionOpen.value &&
    !props.mineEntryPending,
);
// Other panels and cinematic presentations take precedence over the name popup.
// Construction retains the last reveal receipt; it is not an animation busy flag.
const townMenuActive = computed(
  () =>
    props.active &&
    !paused.value &&
    !settings.isSettingsOpen &&
    !dialogMode.value &&
    !activeRaid.value &&
    !eventTown.value.transition?.pending &&
    !openingPresentation.value &&
    !firstLightsOpen.value &&
    !tourOpen.value &&
    !museumOpen.value &&
    !collectionOpen.value &&
    !props.mineEntryPending,
);
watch(
  () => props.openMuseum,
  (open) => {
    if (!props.active) return;
    closeDialog();
    museumOpen.value = open && campaign.canReplay;
    if (open && !campaign.canReplay) {
      selectBuilding('museum');
      emit('museum-change', false);
    }
  },
);
function closeDialog() {
  dialogMode.value = '';
}
function collectVipSpending(receipt) {
  const amount = campaign.collectVipSpending(receipt);
  if (!amount) return;
  vipCollections.value.push({
    amount,
    serial: ++collectionSerial,
    origin: townScene.value?.collectionOrigin(receipt.building),
  });
}
// A hidden find (the space-helmet wearer, ...) pays an hour of saloon takings once per
// completed puzzle. `tap` is `{ find, x, y }` from either settlement's map.
function findHidden({ find, x, y }) {
  if (campaign.readOnly) return;
  const coins = campaign.findHidden(find);
  if (!coins) {
    enqueueVisitorNotice([{ kind: `${find}-${coins === null ? 'found' : 'empty'}` }]);
    return;
  }
  closeDialog();
  collection.value = {
    resource: `${find}-coins`,
    amount: coins,
    serial: ++collectionSerial,
    origin: { x, y },
  };
}
// A possible find tapped from far away: it is only found close enough to see it.
function zoomForFind(find) {
  if (!campaign.readOnly) enqueueVisitorNotice([{ kind: `${find}-zoom` }]);
}
function collectMoonstones() {
  const amount = campaign.collectMoonstones();
  if (!amount) return false;
  showCollection('moonstones', amount, 'moonstoneWorkshop');
  return true;
}
function collectIncome() {
  collectionNow.value = Date.now();
  const coins = campaign.collectSaloonIncome(collectionNow.value);
  if (!coins) return false;
  showCollection('coins', coins, 'saloon');
  return true;
}
function showCollection(resource, amount, buildingId) {
  closeDialog();
  collection.value = {
    resource,
    amount,
    serial: ++collectionSerial,
    origin: townScene.value?.collectionOrigin(buildingId),
  };
}
async function selectBuilding(id, locate = true) {
  if (AREA_BY_ID[id]) {
    // A finished level is unveiled by its hammer, like a finished building.
    if (monumentWork(town.value, AREA_BY_ID[id])?.ready) unveilMonument(id);
    else openMonument(id, locate);
    return;
  }
  if (!Object.hasOwn(BUILDING_BY_ID, id)) return;
  selected.value = id;
  if (constructionReady(town.value.projects[id])) {
    finishBuilding(id, false, locate);
    return;
  }
  if (id === 'saloon' && collectIncome()) return;
  if (id === 'moonstoneWorkshop' && collectMoonstones()) return;
  if (id === 'square' && gate.value.available && !activeRaid.value) {
    beginEra();
    return;
  }
  if (id === 'square' && canRingTownBell(eventTown.value)) {
    ringBell();
    return;
  }
  collection.value = null;
  collectionNow.value = Date.now();
  const previousTNT = campaign.powers.find((power) => power.id === 'tnt').quantity;
  if (id === 'blacksmith' && campaign.collectForgeTNT(collectionNow.value)) {
    const amount = campaign.powers.find((power) => power.id === 'tnt').quantity - previousTNT;
    showCollection('tnt', amount, 'blacksmith');
    return;
  }
  await inspectBuilding(id, locate);
}
function ringBell() {
  if (!campaign.ringTownBell(event.value?.id)) return false;
  game.audioManager?.playArcadeCue?.('town-bell');
  announcement.value = t('Bell rung · remaining loss: {coins} coins', { coins: event.value.loss });
  return true;
}
function buildFree(id) {
  const offer = offers.value.get(id);
  if (!offer?.available || offer.cost !== 0) return;
  selected.value = id;
  startWork(offer.stage);
}
// A Build row's tap (TownBuildRow), in every settlement: finish a ready construction, buy
// with coins or build with a builder hammer, as the row shows (parcelAction).
function selectParcel(id) {
  const offer = offers.value.get(id);
  const action = parcelAction(town.value, id, offer);
  if (action === 'finish') finishBuilding(id, true);
  else if (action) {
    selected.value = id;
    if (action === 'buy') startWork(offer.stage, true);
    else useHammer(offer.stage, true);
  }
}
async function inspectBuilding(id, locate = true) {
  if (!Object.hasOwn(BUILDING_BY_ID, id)) return;
  selected.value = id;
  dialogMode.value = 'building';
  await nextTick();
  if (locate !== KEEP_CAMERA) townScene.value?.focusPlace(id);
  const dialog = document.querySelector('.town-dialog');
  if (dialog) {
    dialog.scrollTop = 0;
    dialog.querySelector('.town-dialog-close')?.focus({ preventScroll: true });
  }
}
function visitMuseum() {
  closeDialog();
  if (campaign.canReplay) museumOpen.value = true;
}
function showConstructionSites() {
  museumOpen.value = false;
  closeDialog();
  fullscreen.value = true;
}
defineExpose({ showConstructionSites });
function goMining() {
  collection.value = null;
  closeDialog();
  if (campaign.newLevelsLeft) emit('mine');
  else museumOpen.value = true;
}
// The Build tab's wording of the shared building status.
const plotStatus = (place) => buildingStatus(town.value, place.id, { context: 'list' }).text;
function startWork(stage, keepDirectory = false) {
  if (!campaign.upgradeBuilding(selected.value, stage)) return;
  showConstruction(keepDirectory);
  celebrateProject();
  const complete = !town.value.projects[selected.value];
  const puzzles = town.value.projects[selected.value]?.required ?? 0;
  announcement.value = t(
    complete
      ? '{building} is ready!'
      : puzzles === 1
        ? 'Work started at {building}. Complete one puzzle, then tap the building to finish.'
        : 'Work started at {building}. Complete {count} puzzles, then tap the building to finish.',
    {
      building: t(BUILDING_BY_ID[selected.value].shortName),
      count: puzzles,
    },
  );
  latestMoment.value = {
    speaker: CARETAKER,
    title: complete ? 'Building complete!' : 'The first step is yours.',
    text: complete
      ? (BUILDING_BY_ID[selected.value].upgrades[stage]?.story ??
        'Visual modernization. Existing services stay unchanged.')
      : puzzles === 1
        ? 'The materials are ready. Complete one puzzle, then tap the scaffolding to open this building.'
        : t(
            'The materials are ready. Complete {count} puzzles, then tap the scaffolding to open this building.',
            { count: puzzles },
          ),
  };
}
function showConstruction(keepDirectory = false, locate = true) {
  if (pendingPresentation(eventTown.value)) keepDirectory = false;
  if (!keepDirectory) closeDialog();
  // The build list stays open: its builds swap in place without a reveal.
  construction.value = {
    id: selected.value,
    serial: (construction.value?.serial ?? 0) + 1,
    instant: keepDirectory,
    // A finish tapped on the map leaves the camera where it is, even if the town grows.
    keepCamera: locate === KEEP_CAMERA,
  };
  if (!keepDirectory) mapFrame.value?.scrollIntoView({ behavior: 'instant', block: 'nearest' });
  // Work in another settlement happens on that settlement's map.
  const where = placeSettlement(selected.value);
  if (!keepDirectory && where !== HOME_SETTLEMENT)
    nextTick(() => townScene.value?.showSettlement(where));
}
function finishBuilding(id, keepDirectory = false, locate = true) {
  performanceMark('build-tap');
  const stage = town.value.projects[id]?.stage;
  if (!campaign.finishConstruction(id, stage)) return;
  performanceMark('build-accepted');
  selected.value = id;
  showConstruction(keepDirectory, locate);
  celebrateBuilding();
  celebrateProject();
}
// A finished starter project pays its builder hammer with a celebration of its own.
function celebrateProject() {
  const reward = campaign.lastProjectReward;
  if (!reward) return;
  const project = TOWN_PROJECTS.find(({ id }) => id === reward.projects[0]);
  collection.value = {
    resource: 'project-hammer',
    amount: reward.hammers,
    serial: ++collectionSerial,
    origin: townScene.value?.collectionOrigin(selected.value),
  };
  announcement.value = t('Project complete: {project}. The town gives you a builder hammer.', {
    project: t(project.title),
  });
  latestMoment.value = {
    speaker: CARETAKER,
    title: 'Project complete!',
    text: 'Everyone pitched in, so here is a builder hammer from the town. It builds or improves any open building instantly.',
  };
}
function celebrateBuilding() {
  const upgrade = BUILDING_BY_ID[selected.value].upgrades[town.value.buildings[selected.value] - 1];
  latestMoment.value = {
    speaker: upgrade.speaker,
    title: 'Building complete!',
    text: upgrade.story,
  };
  announcement.value = t('{building} is ready!', {
    building: t(BUILDING_BY_ID[selected.value].shortName),
  });
}
function useHammer(stage, keepDirectory = false) {
  if (!campaign.useBuilderHammer(selected.value, stage)) return;
  showConstruction(keepDirectory);
  celebrateBuilding();
  celebrateProject();
}

function finishRaid() {
  if (!activeRaid.value) return;
  const id = activeRaid.value.id;
  if (!event.value?.seen) campaign.markRaidSeen(id);
  if (!event.value?.seen) return;
  const receipt = { ...event.value };
  if (receipt.outcome === 'protected' || receipt.loss > 0) raidNotice.value = receipt;
  if (receipt.bounty) game.audioManager?.playArcadeCue?.('jackpot');
  activeRaid.value = null;
  latestMoment.value = banditStory.value;
  announcement.value = banditStory.value.text;
}
function replayRaid() {
  closeDialog();
  raidNotice.value = null;
  if (!event.value || activeRaid.value) return;
  activeRaid.value = { ...event.value };
  raidPhase.value = incidentPhase(event.value, 0);
  mapFrame.value?.scrollIntoView({
    behavior: settings.reducedMotion ? 'instant' : 'smooth',
    block: 'start',
  });
}
function visibilityChanged() {
  paused.value = document.hidden;
  collectionNow.value = Date.now();
}
function enterVillage() {
  collectionNow.value = Date.now();
  fullscreen.value = true;
  tourOpen.value = false;
  museumOpen.value = props.openMuseum && campaign.canReplay;
  campaign.lastConstruction = [];
  campaign.accrueSaloonIncome();
  campaign.resolveBandits();
  if (event.value && !event.value.seen) {
    activeRaid.value = { ...event.value };
    raidPhase.value = incidentPhase(event.value, 0);
  }
  if (props.openMuseum && !campaign.canReplay) {
    selectBuilding('museum');
    emit('museum-change', false);
  }
}
watch(
  () => props.active,
  (active) => {
    if (active) enterVillage();
    else {
      closeDialog();
      museumOpen.value = false;
      fullscreen.value = false;
      activeRaid.value = null;
      raidNotice.value = null;
      collection.value = null;
    }
  },
  { flush: 'sync' },
);
onMounted(() => {
  collectionClock = setInterval(() => {
    if (props.active && !document.hidden) collectionNow.value = Date.now();
  }, 1000);
  visibilityChanged();
  document.addEventListener('visibilitychange', visibilityChanged);
  if (props.active) enterVillage();
});
onBeforeUnmount(() => {
  clearInterval(collectionClock);
  document.removeEventListener('visibilitychange', visibilityChanged);
  if (fullscreen.value) document.body.style.overflow = previousOverflow ?? '';
});
</script>
