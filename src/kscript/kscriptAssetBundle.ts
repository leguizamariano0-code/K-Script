/**
 * K-Script Embedded Asset Container Specification (.koko single-file bundle)
 * 
 * Allows embedding images, vector graphics, 3D meshes (GLTF/OBJ), audio, and datasets
 * directly into K-Script source files without requiring external folders or broken links.
 */

export interface EmbeddedAsset {
  id: string;
  name: string;
  type: 'IMAGEN' | 'MALLA_3D' | 'AUDIO' | 'VIDEO' | 'DATASET' | 'VECTOR';
  mimeType: string;
  format: string;
  dataBase64: string;
  sizeBytes: number;
  description?: string;
  metadata?: Record<string, string | number>;
}

export interface KScriptParseResult {
  codeOnly: string;
  assets: EmbeddedAsset[];
  rawKoko: string;
}

export class KScriptAssetBundle {
  /**
   * Encodes a file into an embedded K-Script asset block
   */
  public static createAssetDirective(
    name: string,
    type: 'IMAGEN' | 'MALLA_3D' | 'AUDIO' | 'VIDEO' | 'DATASET' | 'VECTOR',
    mimeType: string,
    format: string,
    base64Data: string,
    description: string = ''
  ): string {
    const cleanId = name.replace(/[^a-zA-Z0-9_]/g, '_');
    const header = `@Incrustar: ${type}[${cleanId}, formato: "${format}", mime: "${mimeType}", desc: "${description}"]`;
    return `${header} {\n  ${base64Data}\n}`;
  }

  /**
   * Parses a .koko single-file script extracting executable code and embedded asset blocks
   */
  public static parse(rawScript: string): KScriptParseResult {
    const assets: EmbeddedAsset[] = [];
    
    // Regex for: @Incrustar: TIPO[id, params...] { ...base64... }
    const assetBlockRegex = /@Incrustar:\s*(IMAGEN|MALLA_3D|AUDIO|VIDEO|DATASET|VECTOR)\[([a-zA-Z0-9_]+)(?:,\s*([^\]]*))?\]\s*\{([\s\S]*?)\}/g;

    let match: RegExpExecArray | null;
    while ((match = assetBlockRegex.exec(rawScript)) !== null) {
      const type = match[1] as EmbeddedAsset['type'];
      const id = match[2];
      const paramsRaw = match[3] || '';
      const dataRaw = match[4].replace(/\s+/g, ''); // strip newlines/spaces

      // Parse params like: formato: "webp", mime: "image/webp", desc: "..."
      let format = 'bin';
      let mimeType = 'application/octet-stream';
      let description = '';

      const formatMatch = paramsRaw.match(/formato:\s*["']([^"']+)["']/i);
      if (formatMatch) format = formatMatch[1];

      const mimeMatch = paramsRaw.match(/mime:\s*["']([^"']+)["']/i);
      if (mimeMatch) mimeType = mimeMatch[1];

      const descMatch = paramsRaw.match(/desc:\s*["']([^"']+)["']/i);
      if (descMatch) description = descMatch[1];

      // Approximate byte size from base64 length
      const sizeBytes = Math.round((dataRaw.length * 3) / 4);

      assets.push({
        id,
        name: id,
        type,
        mimeType,
        format,
        dataBase64: dataRaw,
        sizeBytes,
        description
      });
    }

    // Strip asset blocks out of the executable code part
    const codeOnly = rawScript.replace(assetBlockRegex, '').trim();

    return {
      codeOnly,
      assets,
      rawKoko: rawScript
    };
  }

  /**
   * Helper to convert an uploaded File to base64
   */
  public static async fileToBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result as string;
        resolve(result);
      };
      reader.onerror = (error) => reject(error);
      reader.readAsDataURL(file);
    });
  }

  /**
   * Extracts data URL for direct <img> or <audio> rendering
   */
  public static getAssetDataUrl(asset: EmbeddedAsset): string {
    if (asset.dataBase64.startsWith('data:')) {
      return asset.dataBase64;
    }
    return `data:${asset.mimeType};base64,${asset.dataBase64}`;
  }
}
