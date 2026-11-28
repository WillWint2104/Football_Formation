import { toSessionContent } from "../../lib/designer/contract";
import { validateSessionPackage } from "../../lib/designer/package";
import { tacticalSceneSchema, type TacticalScene } from "../../lib/domain/tactical-scene";
import { domainBundleSchema } from "../../lib/domain/validation";
import { contextArea } from "../../lib/tactical/context";
import { companionExample } from "./companion";
import { libraryPreviewExample } from "./library-preview";

type Point = [number, number];
type Track = TacticalScene["stages"][number]["tracks"][number];
type Context = NonNullable<TacticalScene["context"]>;
const neutral = { kind: "neutral", boundary: true } as const;
const pitch = { kind: "pitch", region: "full", attack: "positive-x" } as const;
const point = ([x, y]: Point) => ({ x, y });
const square: Point[] = [[2, 3], [6, 2], [10, 5], [7, 10], [2, 9], [5, 5], [7, 7]];
const arrows = (moves: [Point, Point, "pass" | "run" | "press"][]): Track[] => moves.map(([from, to, movement], index) =>
  ({ kind: "annotation", id: "action-" + index, visibleFrom: 0, visibleUntil: 4, annotation: { kind: "arrow", from: point(from), to: point(to), movement } }));
function scene(id: string, title: string, context: Context, length: number, width: number, players: Point[], redCount: number, ball: Point,
  moves: Parameters<typeof arrows>[0], markers: Point[] = [], goals: Point[] = []) {
  return tacticalSceneSchema.parse({
    id, organizationId: "illustrative-club", schemaVersion: "1.0", revision: 3, units: "metres", field: { length, width }, context,
    entities: [...players.map((position, index) => ({
      id: "p-" + index, kind: "player", team: index >= players.length - redCount ? "b" : "a", number: index % 11 + 1,
      position: point(position), headingDegrees: 0, positionLabel: null,
    })), ...markers.map((position, index) => ({ id: "cone-" + index, kind: "equipment", equipment: "cone", position: point(position), headingDegrees: 0 })),
    ...goals.map((position, index) => ({ id: "goal-" + index, kind: "equipment", equipment: "goal", position: point(position), headingDegrees: 0 })),
    { id: "ball", kind: "ball", position: point(ball), headingDegrees: 0 }],
    stages: [{ id: "setup", title, durationSeconds: 4, tracks: arrows(moves) },
      { id: "progression", title: "Progression", durationSeconds: 4, tracks: [] }],
  });
}

export function diagramFirstFixture({ defensiveHalf = false } = {}) {
  const bundle = libraryPreviewExample(), pkg = companionExample();
  const sample = bundle.sessions.find(session => session.content.title === "Rondos & Positional Play")!;
  const stations = scene("stations", "Station A · saved setup", neutral, 12, 12, square, 2, [3.1, 3.5],
    [[[3, 3.7], [5.4, 2.4], "pass"]], [[.55, .55], [11.45, .55], [.55, 11.45], [11.45, 11.45]]);
  const rondo = scene("square", "Play away from pressure", neutral, 12, 12, square, 2, [3.1, 3.5],
    [[[3.2, 3.5], [5.3, 2.6], "pass"], [[6.8, 2.6], [9.2, 4.6], "pass"]], [[.55, .55], [11.45, .55], [.55, 11.45], [11.45, 11.45]]);
  const game = scene("game", "Regain and attack forward", neutral, 40, 30,
    [[7, 15], [17, 5], [14, 24], [25, 13], [33, 22], [30, 7], [22, 6], [21, 21], [16, 14], [34, 15]], 5, [8.8, 14.2],
    [[[9, 14], [16, 6.6], "pass"], [[26, 14.3], [31, 10.3], "run"], [[20.6, 19.6], [19, 15.9], "press"]],
    [[.6, .6], [39.4, .6], [.6, 29.4], [39.4, 29.4]], [[1.7, 15], [38.3, 15]]);
  const vertical = scene("vertical", "Release a runner beyond the back line", { ...pitch, region: "attacking-half" }, 105, 68,
    [[58, 35], [67, 14], [66, 55], [76, 35], [88, 13], [89, 52], [94, 33],
      [71, 25], [74, 47], [87, 28], [88, 41], [102, 34]], 5, [60, 33],
    [[[60, 33], [66, 16.5], "pass"], [[69, 14], [85.5, 13], "pass"], [[78.3, 35], [92, 34], "run"]]);
  const defensive = defensiveHalf ? scene("defensive-half", "Hold the block and force play wide",
    { ...pitch, region: "defensive-half" }, 105, 68,
    [[7, 34], [19, 12], [18, 27], [18, 43], [19, 56], [31, 26], [30, 42],
      [44, 12], [39, 27], [40, 40], [44, 55], [28, 49]], 5, [40, 42],
    [[[40, 42], [44, 54], "pass"], [[30, 42], [37, 44], "press"], [[18, 43], [23, 48], "run"]]) : null;
  const setPiece = scene("set-piece", "Right-side corner · near-post run",
    { ...pitch, region: "set-piece", setPiece: { type: "corner", phase: "attacking", side: "right" } }, 105, 68,
    [[102, 66.2], [86, 43], [89, 33], [93, 25], [81, 51], [102, 34], [97, 42], [96, 33], [99, 26], [88, 49]], 5, [104.2, 67.2],
    [[[102.8, 65.9], [98, 41], "pass"], [[87.7, 43], [95, 40.5], "run"], [[90.1, 33.4], [95, 32.4], "run"]]);
  setPiece.stages[0].tracks.push({ id:"near-post", kind:"annotation", visibleFrom:0, visibleUntil:4,
    annotation:{ kind:"area", area:{ origin:{ x:95, y:37 }, length:6, width:8 }, label:"Near-post target" } });
  const scenes = [rondo, game, defensive ?? vertical, setPiece, stations];
  const examples: readonly (readonly [string, number, string, string, string])[] = [
    ["Square Rondo", 12, "Receive side-on and find the free player.", "Play 5v2. Rotate the defenders after a regain.", "Add a one-touch pass after every third pass."],
    ["Small-sided transition game", 18, "Attack quickly when possession changes.", "Play 5v5 to two mini-goals. Restart with the closest spare ball.", "Give the team in possession six seconds to finish."],
    defensiveHalf
      ? ["Defending in a compact block", 20, "Protect central passing lanes and press when the ball travels wide.", "Start with two compact blue lines in front of goal. Reds circulate across the block. On the pass wide, the near midfielder presses and the back line shifts across together.", "After a regain, find a forward pass before the reds recover."]
      : ["Vertical attacking half", 20, "Release a runner beyond the back line.", "Start at halfway. Play to the wide teammate, then time the central run to attack the box.", "Allow a defender to track the run from midfield."],
    ["Attacking corner", 10, "Create first contact at the near post.", "Deliver from the right. Delay the two box runs until the kicker starts the approach.", "Repeat from the other side with mirrored roles."],
    ["Four-station Rondo", 15, "Give each group repeated opportunities to receive under pressure.", "Create four stations, then rotate defenders within each group.", "Rotate the groups after two minutes and keep the same area."],
  ] as const;
  pkg.document.session.name = defensiveHalf ? "Defend the middle, press wide" : "Break the press, attack the space";
  pkg.document.session.team = "First Team";
  pkg.document.session.type = "tactical";
  pkg.document.session.objectives = [defensiveHalf ? "Keep the middle closed as the block shifts to press wide." : "Find the spare player under pressure and play forward early."];
  pkg.document.session.focus = defensiveHalf ? ["Compactness", "Pressure and cover", "Transition"] : ["Support angles", "First touch", "Transition"];
  pkg.document.session.activities = examples.map(([name, durationMinutes, point, instruction, progression], index) => {
    const diagram = scenes[index];
    return { id: diagram.id, name, role: index === 0 ? "warm-up" : "exercise", durationMinutes,
      playerCount: diagram.entities.filter(entity => entity.kind === "player").length,
      area: diagram.context?.kind === "neutral" ? contextArea(diagram) : null,
      equipment: [{ name: "Footballs", quantity: 1 }, ...(diagram.context?.kind === "neutral" ? [{ name: "Cones", quantity: 4 }] : [])],
      instructions: [instruction], coachingPoints: [point, "Scan before the ball arrives."],
      progressions: [progression], regressions: [], variations: [],
      diagrams: [{ scene: { id: diagram.id, revision: 3 }, representativeSeconds: 1.5 }] };
  });
  pkg.sceneNamespace = sample.organizationId;
  pkg.scenes = scenes;
  const packageResult = validateSessionPackage(pkg);
  if (!packageResult.ok) throw new Error(JSON.stringify(packageResult.diagnostics));
  sample.content = toSessionContent(pkg.document);
  bundle.scenes.push(...scenes);
  return { bundle: domainBundleSchema.parse(bundle), session: sample, pkg: packageResult.value };
}
