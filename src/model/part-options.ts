import type { Material } from 'three';
import type { MemberSections } from '../domain/design-types.ts';
import type { braceConnectorPlates } from '../domain/specs/brace-connector-spec.ts';
import type { MemberGeometryCache } from './parts/structural-member.ts';

/** Page-independent translation from section/material configuration to part options. */
interface PartDependencies {
  sections: MemberSections;
  materials: Record<
    | 'purlinTie'
    | 'postTie'
    | 'beamTie'
    | 'post'
    | 'pile'
    | 'buried'
    | 'concrete'
    | 'beam'
    | 'brace'
    | 'bracket'
    | 'purlin'
    | 'purlinCap'
    | 'purlinConnector'
    | 'clip'
    | 'moduleCap'
    | 'clamp'
    | 'boltSteel'
    | 'boltNut'
    | 'boltWasher'
    | 'boltSpring',
    Material
  >;
  connections: { plates: typeof braceConnectorPlates };
  geometry: {
    modMats: Material[];
    memberCache?: MemberGeometryCache;
  };
  track: <T extends { dispose(): void }>(resource: T) => T;
}

export function createPartOptions({ sections, materials, connections, geometry, track }: PartDependencies) {
  const { plates } = connections;
  const { modMats, memberCache } = geometry;
  const member = { track, memberCache };

  return {
    purlinTie: { ...member, section: sections.purlinTie, material: materials.purlinTie },
    postTie: { ...member, section: sections.postTie, material: materials.postTie },
    beamTie: {
      ...member,
      section: sections.beamTie,
      material: materials.beamTie,
      gasketMaterial: materials.boltWasher,
      springMaterial: materials.boltSpring,
      nutMaterial: materials.boltNut,
    },
    post: {
      ...member,
      material: materials.post, buriedMaterial: materials.buried,
      pileMaterial: materials.pile, concreteMaterial: materials.concrete,
    },
    brace: { ...member, material: materials.brace },
    braceConnector: {
      bracketMaterial: materials.bracket,
      plates,
      track,
    },
    beam: { ...member, beamSection: sections.beam, beamMaterial: materials.beam },
    purlin: {
      ...member,
      purlinSection: sections.purlin,
      purlinMaterial: materials.purlin,
      purlinCapMaterial: materials.purlinCap,
      purlinConnector: {
        purlinConnectorMaterial: materials.purlinConnector,
        track,
      },
      purlinClip: {
        clipMaterial: materials.clip,
        track,
      },
    },
    module: {
      purlinSection: sections.purlin,
      moduleCapMaterial: materials.moduleCap,
      modMats,
      track,
    },
    clamp: {
      purlinSection: sections.purlin,
      clampMaterial: materials.clamp,
      track,
    },
    bolts: {
      boltSteelMaterial: materials.boltSteel,
      nutMaterial: materials.boltNut,
      washerMaterial: materials.boltWasher,
      springMaterial: materials.boltSpring,
      track,
    },
  };
}
