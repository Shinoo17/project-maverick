/*
Arcade: short skill challenges (docs/arcade-idea.md). Each mode offers a few stages, and a
stage is one of the existing maps with its own route or rule. No mode runs yet: the Arcade
screens show them as previews, and START stays off until a mode is built. What a stage's map
page shows beyond this file is in missions.ts.

Pictures, all in public/assets/menu:
  arcade-<mode>.webp            the mode's artwork
  examples/<mode>-<1..3>.webp   three moments that explain the mode, with `examples` as captions
  charts/<stage>.webp           the stage's ground from above, and <stage>-height.webp its heights
*/
import type { LocalizedText } from '../schemas'

export type ArcadeModeId = 'terrain-hugging' | 'precision-flight' | 'silent-strike' | 'missile-gauntlet' | 'interception' | 'survival'

export type ArcadeLevel = 'novice' | 'advanced' | 'expert'

export interface ArcadeStage {
  /** Also names the stage's chart (scripts/arcade-charts.ts). */
  id: string
  name: LocalizedText
  /** Map the stage is flown on (src/content/maps). */
  mapId: string
  /** Draft difficulty. */
  level: ArcadeLevel
  /** One or two sentences for this stage's map page. */
  brief: LocalizedText
}

export interface ArcadeModeDefinition {
  id: ArcadeModeId
  name: LocalizedText
  /** One line that says what the player does. */
  summary: LocalizedText
  /** What the three example pictures show, in the order things happen. */
  examples: readonly [LocalizedText, LocalizedText, LocalizedText]
  /** Never empty: the first stage is the default. */
  stages: readonly [ArcadeStage, ...ArcadeStage[]]
}

const text = (en: string, th: string): LocalizedText => ({ en, th })
const stage = (id: string, mapId: string, level: ArcadeLevel, name: LocalizedText, brief: LocalizedText): ArcadeStage => ({ id, mapId, level, name, brief })

export const arcadeModes: readonly ArcadeModeDefinition[] = [
  {
    id: 'terrain-hugging',
    name: { en: 'Terrain Hugging', th: 'บินเลียบพื้น' },
    summary: { en: 'Fly as low as you dare. The lower you stay, the faster you score.', th: 'บินให้ต่ำที่สุดเท่าที่กล้า ยิ่งต่ำยิ่งได้คะแนนเร็ว' },
    examples: [text('Fly low', 'บินให้ต่ำ'), text('Follow the ground', 'ไต่ตามพื้น'), text('One touch ends it', 'แตะพื้นคือจบ')],
    stages: [
      stage('sea-skimmer', 'islands', 'advanced', text('Sea Skimmer', 'เฉียดผิวน้ำ'),
        text('Weave between the limestone towers a few metres above the water.', 'บินสลับหลบเสาหินปูน สูงจากผิวน้ำไม่กี่เมตร')),
      stage('wind-farm-run', 'flat-range', 'novice', text('Wind Farm Run', 'ฝ่าฟาร์มกังหัน'),
        text('Slalom through eleven wind turbines while the ground rises under you.', 'บินซิกแซกผ่านกังหันลม 11 ต้น บนพื้นที่ค่อย ๆ สูงขึ้น')),
      stage('canyon-floor', 'crimson-canyon', 'advanced', text('Canyon Floor', 'ก้นหุบผา'),
        text('Follow the river from end to end, under both great arches.', 'บินตามแม่น้ำตลอดสาย ลอดซุ้มหินยักษ์ทั้งสอง')),
    ],
  },
  {
    id: 'precision-flight',
    name: { en: 'Precision Flight', th: 'บินผาดโผน' },
    summary: { en: 'Pass every point at its own height, heading and bank angle.', th: 'ผ่านทุกพอยต์ให้ตรงความสูง ทิศทาง และมุมเอียงที่กำหนด' },
    examples: [text('Match the bank', 'เอียงให้ตรงมุม'), text('Dive through', 'ดิ่งผ่านช่อง'), text('Turn for the next', 'วกเข้าพอยต์ถัดไป')],
    stages: [
      stage('moon-gate', 'islands', 'advanced', text('Moon Gate', 'ซุ้มหินพระจันทร์'),
        text('Through Moon Gate, along the winding strait, then up into High Eye.', 'ลอด Moon Gate ไปตามช่องแคบคดเคี้ยว แล้วไต่เข้าช่อง High Eye')),
      stage('bridge-rush', 'flat-range', 'novice', text('Bridge Rush', 'ลอดสะพาน'),
        text('Two bridges, a rock spire and a tunnel, all below the canyon rim.', 'สองสะพาน หนึ่งเสาหิน และอุโมงค์ ทั้งหมดอยู่ใต้ขอบผา')),
      stage('tunnel-run', 'crimson-canyon', 'expert', text('Tunnel Run', 'ลอดอุโมงค์'),
        text('Leave the river, thread the Echo Creek tunnel and loop back through an arch.', 'แยกจากแม่น้ำ ลอดอุโมงค์ Echo Creek แล้ววนกลับผ่านซุ้มหิน')),
    ],
  },
  {
    id: 'silent-strike',
    name: { en: 'Silent Strike', th: 'โจมตีเงียบ' },
    summary: { en: 'Follow the valleys under the radar, strike the target, then get out.', th: 'บินตามร่องเขาหลบเรดาร์ เข้าโจมตีเป้าหมาย แล้วหนีออกมา' },
    examples: [text('Hide in the valley', 'ซ่อนในร่องเขา'), text('Pop up and strike', 'โผล่ขึ้นโจมตี'), text('Get out low', 'หนีออกแบบต่ำ')],
    stages: [
      stage('hidden-strait', 'islands', 'advanced', text('Hidden Strait', 'ช่องแคบลับ'),
        text('The strait\'s walls hide you from the radar until the last bend.', 'ผาสองข้างช่องแคบบังเรดาร์ให้ จนถึงโค้งสุดท้าย')),
      stage('river-valley', 'flat-range', 'novice', text('River Valley', 'หุบเขาแม่น้ำ'),
        text('Stay on the river until the last ridge. The radar covers the plain behind it.', 'เกาะแม่น้ำไปจนถึงสันเขาสุดท้าย เรดาร์คุมที่ราบด้านหลัง')),
      stage('red-valley', 'crimson-canyon', 'expert', text('Red Valley', 'บุก Red Valley'),
        text('Cross the canyons to the enemy airfield, strike, and leave along the south wall.', 'ลัดร่องผาไปถึงสนามบินศัตรู โจมตี แล้วหนีออกตามแนวผา')),
    ],
  },
  {
    id: 'missile-gauntlet',
    name: { en: 'Missile Gauntlet', th: 'ฝ่ามิสไซล์' },
    summary: { en: 'Missiles keep coming. Break, flare and stay alive.', th: 'มิสไซล์ยิงเข้ามาไม่หยุด หักหลบ ปล่อยแฟลร์ และเอาตัวรอด' },
    examples: [text('Missiles launch', 'มิสไซล์ถูกยิง'), text('Break and flare', 'หักหลบ ปล่อยแฟลร์'), text('Hide behind rock', 'ใช้ผาหินบัง')],
    stages: [
      stage('high-eye', 'islands', 'novice', text('High Eye', 'ช่องผาสูง'),
        text('Launchers on four rock towers. The same rock is your cover.', 'ฐานยิงอยู่บนเสาหินสี่จุด และหินเดียวกันนี้คือที่กำบัง')),
      stage('open-lake', 'flat-range', 'expert', text('Open Lake', 'ทะเลสาบเปิด'),
        text('No cover at all. Only flares, chaff and hard turns.', 'ไม่มีที่กำบังเลย มีแค่แฟลร์ แชฟฟ์ และการหักเลี้ยว')),
      stage('echo-arch', 'crimson-canyon', 'advanced', text('Echo Arch', 'ซุ้มผา Echo'),
        text('Launchers on the rim fire down into the basin. Stay low, use the arch.', 'ฐานยิงบนขอบผายิงลงมาในแอ่ง บินต่ำและใช้ซุ้มหินบัง')),
    ],
  },
  {
    id: 'interception',
    name: { en: 'Interception', th: 'สกัดกั้น' },
    summary: { en: 'Shoot the targets down before they reach the protected zone.', th: 'ยิงเป้าหมายให้ตกก่อนบินถึงเขตที่กำหนด' },
    examples: [text('Find the bombers', 'หาฝูงทิ้งระเบิด'), text('Close the gap', 'ไล่ให้ทัน'), text('Hold the line', 'กันไม่ให้ถึงเขต')],
    stages: [
      stage('coastal-airbase', 'islands', 'novice', text('Coastal Airbase', 'ฐานทัพริมทะเล'),
        text('Bombers come in over the islands from the east. The base must not be hit.', 'ฝูงทิ้งระเบิดมาจากทิศตะวันออกข้ามหมู่เกาะ ห้ามให้ถึงฐานทัพ')),
      stage('solar-tower', 'flat-range', 'advanced', text('Solar Tower', 'หอพลังแสงอาทิตย์'),
        text('The targets follow the foot of the mountains towards the solar tower.', 'เป้าหมายบินเลาะตีนเขาเข้าหาหอพลังแสงอาทิตย์')),
      stage('canyon-interception', 'crimson-canyon', 'expert', text('Canyon Interception', 'สกัดในหุบผา'),
        text('Low, fast targets use the outer canyon as cover. Cut them off.', 'เป้าหมายบินต่ำและเร็ว ใช้ร่องผาด้านนอกบังตัว ต้องดักให้ทัน')),
    ],
  },
  {
    id: 'survival',
    name: { en: 'Survival', th: 'ฝ่าฝูงบิน' },
    summary: { en: 'Enemy squadrons arrive in waves. Make every round last.', th: 'รับมือฝูงบินศัตรูที่เข้ามาเป็น Wave ใช้อาวุธให้คุ้มทุกนัด' },
    examples: [text('A wave arrives', 'ฝูงบินเข้ามา'), text('Fight outnumbered', 'สู้กับหลายลำ'), text('Then the next one', 'แล้วระลอกถัดไป')],
    stages: [
      stage('karst-sea', 'islands', 'novice', text('Karst Sea', 'ทะเลเสาหิน'),
        text('Dive between the towers to break their locks.', 'ดำลงระหว่างเสาหินเพื่อสลัดการล็อก')),
      stage('last-runway', 'flat-range', 'advanced', text('Last Runway', 'รันเวย์สุดท้าย'),
        text('Open sky over the airfield, nowhere to hide.', 'ฟ้าเปิดเหนือสนามบิน ไม่มีที่ซ่อน')),
      stage('red-basin', 'crimson-canyon', 'expert', text('Red Basin', 'แอ่งผาแดง'),
        text('Fight inside the ring of cliffs, or climb out and be seen.', 'สู้ในวงล้อมหน้าผา หรือไต่ออกไปแล้วถูกมองเห็น')),
    ],
  },
]

export function getArcadeMode(id: ArcadeModeId): ArcadeModeDefinition {
  const mode = arcadeModes.find(item => item.id === id)
  if (!mode) throw new Error(`arcadeMode: unknown id "${id}"`)
  return mode
}

/** The stage with this id, or the mode's first stage. */
export function getArcadeStage(mode: ArcadeModeDefinition, stageId: string): ArcadeStage {
  return mode.stages.find(item => item.id === stageId) ?? mode.stages[0]
}

export const arcadeModePicture = (id: ArcadeModeId) => `/assets/menu/arcade-${id}.webp`
export const arcadeExamplePicture = (id: ArcadeModeId, index: number) => `/assets/menu/examples/${id}-${index + 1}.webp`
export const arcadeChartPicture = (item: ArcadeStage) => `/assets/menu/charts/${item.id}.webp`
export const arcadeHeightPicture = (item: ArcadeStage) => `/assets/menu/charts/${item.id}-height.webp`
