import type { Session } from "../domain/session";
import type { DomainBundle } from "../domain/validation";
import { applySessionContent, blankDesignerDocument, exportDocument } from "./contract";
import { validateSessionPackage } from "./package";

export function savedSessionPackage(bundle: DomainBundle, session: Session) {
  const exact = bundle.sessions.find(item => item.id === session.id && item.revision === session.revision && item.organizationId === bundle.organizationId);
  if (!exact) throw new Error("The exact session revision is missing.");
  const pins = new Set(exact.content.activities.flatMap(activity => activity.content.diagrams.map(pin => JSON.stringify([pin.scene.id, pin.scene.revision]))));
  const scenes = bundle.scenes.filter(scene => pins.has(JSON.stringify([scene.id, scene.revision])) && scene.organizationId === bundle.organizationId);
  const document = applySessionContent(blankDesignerDocument(), exact.content);
  document.session.type = exact.content.kind;
  const payload = validateSessionPackage({ format: "football-formation-session-package", schemaVersion: scenes.some(scene => scene.schemaVersion === "1.1") ? "1.1" : "1.0",
    sceneNamespace: bundle.organizationId, document: exportDocument(document), scenes });
  if (!payload.ok) throw new Error(payload.diagnostics.map(issue => issue.message).join(" "));
  return payload.value;
}
