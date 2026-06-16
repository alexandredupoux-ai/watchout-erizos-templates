const request = require('superagent');
const path = require('path');
const uuid = require('uuid');

const assetManagerName = "PC-Maintenance";

const runners = [
  {
    "ip": "192.168.19.21",
    "folder": "D:\\\\WATCHOUT7\\\\.wo\\\\display_assets"
  },
  {
    "ip": "192.168.19.18",
    "folder": "D:\\\\WATCHOUT7\\\\.wo\\\\display_assets"
  }
];

const VideoTemplate = [
  {
    "id": "source",
    "title": "Source",
    "type": "OPTIONS",
    "value": "Media",
    "meta": {
      "options": [
        {
          "id": "AUX1",
          "title": "SDI 1"
        },
        {
          "id": "AUX2",
          "title": "SDI 2"
        },
        {
          "id": "AUX3",
          "title": "SDI 3"
        },
        {
          "id": "AUX4",
          "title": "SDI 4"
        },
        {
          "id": "MEDIA",
          "title": "Media"
        }
      ]
    }
  },
  {
    "id": "media",
    "title": "Media",
    "type": "MEDIA",
    "value": ""
  }
];

exports.templates = [
  {
    "id": "Mire",
    "title": "Mire",
    "fields": []
  },
  {
    "id": "Main Timeline",
    "title": "Main Timeline",
    "fields": []
  },
  {
    "id": "Chargement",
    "title": "Chargement",
    "fields": []
  },
  {
    "id": "JDPX",
    "title": "JDPX",
    "fields": [
      {
        "id": "source",
        "title": "Source",
        "type": "OPTIONS",
        "value": "Media",
        "meta": {
          "options": [
            {
              "id": "AUX1",
              "title": "SDI 1"
            },
            {
              "id": "AUX2",
              "title": "SDI 2"
            },
            {
              "id": "AUX3",
              "title": "SDI 3"
            },
            {
              "id": "AUX4",
              "title": "SDI 4"
            },
            {
              "id": "MEDIA",
              "title": "Media"
            }
          ]
        }
      },
      {
        "id": "media",
        "title": "Media",
        "type": "MEDIA",
        "value": ""
      }
    ]
  },
  {
    "id": "CDPX",
    "title": "CDPX",
    "fields": [
      {
        "id": "source",
        "title": "Source",
        "type": "OPTIONS",
        "value": "Media",
        "meta": {
          "options": [
            {
              "id": "AUX1",
              "title": "SDI 1"
            },
            {
              "id": "AUX2",
              "title": "SDI 2"
            },
            {
              "id": "AUX3",
              "title": "SDI 3"
            },
            {
              "id": "AUX4",
              "title": "SDI 4"
            },
            {
              "id": "MEDIA",
              "title": "Media"
            }
          ]
        }
      },
      {
        "id": "media",
        "title": "Media",
        "type": "MEDIA",
        "value": ""
      }
    ]
  },
  {
    "id": "PR",
    "title": "PR",
    "fields": [
      {
        "id": "source",
        "title": "Source",
        "type": "OPTIONS",
        "value": "Media",
        "meta": {
          "options": [
            {
              "id": "AUX1",
              "title": "SDI 1"
            },
            {
              "id": "AUX2",
              "title": "SDI 2"
            },
            {
              "id": "AUX3",
              "title": "SDI 3"
            },
            {
              "id": "AUX4",
              "title": "SDI 4"
            },
            {
              "id": "MEDIA",
              "title": "Media"
            }
          ]
        }
      },
      {
        "id": "media",
        "title": "Media",
        "type": "MEDIA",
        "value": ""
      }
    ]
  },
  {
    "id": "Timeline 1",
    "title": "Timeline 1",
    "fields": []
  },
  {
    "id": "Generique",
    "title": "Generique",
    "fields": []
  }
];

async function initialize(op, machine) {
  machine.cached ??= {};
  machine.states ??= {};
  machine.in ??= {};
  // As the show may have changed, always parse show file.
  /*if (machine.timelines)
    return;
  */
  try {
    const show = await request.get(`http://${machine.address}:3019/v0/show`);
    if (!show.body?.show)
      return;

    const timelines = {};
    for (const id in show.body.show.timelines) {
      const timeline = show.body.show.timelines[id];
      const { name } = timeline;

      const info = { id, path: timeline.path || [] };
      for (const cueId in timeline.cues) {
        const cue = timeline.cues[cueId];

        switch (cue.name) {
          case 'cut':
            info.cue = cueId;
            break;

          case 'pause':
            info.pauseCue = cueId;
            break;
        }
      }

      timelines[name.toLowerCase()] = info;
    }

    machine.timelines = timelines;
  } catch (error) {
    log(op, 'Failed to parse show file', error);
  }
}

exports.prepare = async (op, machine, assets) => {
  await initialize(op, machine);
  const specs = [];

  for (const asset of assets) {
    if (machine.cached[asset]) continue;
    const disk_folder_path = path.dirname(asset);
    const filename = path.basename(asset);
    const ext = path.extname(asset);

    let kind;
    switch (ext?.toLowerCase()) {
      case '.mp4':
      case '.mov':
      case '.mkv':
        kind = 'video';
        break;
      case '.png':
      case '.jpg':
      case '.jpeg':
        kind = 'image';
        break;
    }
    if (!kind) {
      log(op, `Unknown media type '${ext}'`);
      continue;
    }

    const asset_id = uuid.v4();
    specs.push({
      asset_id,
      kind,
      disk_folder_path,
      file_names: [filename],
      asset_path: ['_erizos_transfer'],
      parent: null,
      targets_remote: false,
    });
    machine.cached[asset] = asset_id;
  }

  if (!specs.length) return;

  await request.post(`http://${machine.address}:3023/create-assets-from-pack`).send({ source_type: 'unknown', specs });

  await new Promise((resolve) => setTimeout(resolve, 10000));

  const list = await request.get(`http://${machine.address}:3023/export/files`).send(specs.map((spec) => spec.asset_id));

  const tasks = [];
  for (const file in list.body.files) {
    const size = list.body.files[file];
    tasks.push({
      source: { hostRef: assetManagerName, port: 3023, url: `assets/${encodeURIComponent(file)}`, local: file, size },
      target: file,
    });
  }

  if (tasks.length > 0 && runners.length > 0) {
    await Promise.allSettled(
      runners.map((runner) =>
        request.post(`http://${runner.ip}:3017/v0/files/add_download_job`).send({ tasks, downloadDir: runner.folder }),
      ),
    );
  }
};

exports.in = async (op, machine, payload, preview) => {
  await initialize(op, machine);
  if (!machine.timelines)
    return;

  for (const template in payload) {
    let timeline = template;

    const fields = payload[template];
    if (fields) {
      switch (fields.source) {
        case 'AUX1':
        case 'AUX2':
        case 'AUX3':
        case 'AUX4':
          timeline += `|${fields.source}`;
          delete machine.states[template];
          break;

        case 'MEDIA':
          if (!fields.media) {
            log(op, 'Page has no media selected');
            continue;
          }

          const count = (machine.states[template] || 0) + 1;
          machine.states[template] = count;
          timeline += (count % 2 === 1 ? '|A' : '|B');

          const id = machine.cached[fields.media];
          if (!id) {
            log(op, 'Asset not cached', { file: fields.media });
            continue;
          }

          const mediaInfo = machine.timelines[timeline.toLowerCase()];
          const rootFolder = mediaInfo?.path?.[0] || template;

          await request.post(`http://${machine.address}:3023/api/v0/clone-asset`)
                        .send({
                          source: id,
                          newName: path.basename(fields.media),
                          fps: null,
                          color: null,
                          targetPath: [
                            rootFolder,
                            template,
                            timeline + "_dyn_visual",
                          ]
                        });

          await new Promise(resolve => setTimeout(resolve, 1000));
          break;
      }
    }

    const info = machine.timelines[timeline.toLowerCase()];
    if (!info) {
      log(op, `Animation '${timeline}' not found`);
      continue;
    }

    if (machine.in[template] && info.cue) {
      log(op, `Play Animation '${timeline}' From Cut Cue`, { timelineId: info.id, cueId: info.cue });
      request.post(`http://${machine.address}:3019/v0/jump-to-cue/${info.id}/${info.cue}?state=play`).catch(() => null);

    } else {
      log(op, `Play Animation '${timeline}'`, { timelineId: info.id });
      request.post(`http://${machine.address}:3019/v0/play/${info.id}`).catch(() => null);
    }

    machine.in[template] = timeline;
  }
};

exports.out = async (op, machine, payload, preview) => {
  await initialize(op, machine);
  if (!machine.timelines) return;

  for (const template in payload) {
    const timeline = machine.in[template];
    if (!timeline) continue;

    const info = machine.timelines[timeline.toLowerCase()];
    if (!info) continue;

    if (info.pauseCue) {
      await request.post(`http://${machine.address}:3019/v0/jump-to-cue/${info.id}/${info.pauseCue}?state=play`).catch(() => null);
    } else {
      await request.post(`http://${machine.address}:3019/v0/play/${info.id}`).catch(() => null);
    }
    delete machine.in[template];
  }
};
