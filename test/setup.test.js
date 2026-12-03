import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// public/setup/setup.js is a browser script — load it in a sandbox without a document.
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(new URL('../public/setup/setup.js', import.meta.url), 'utf8'), sandbox);
const { cameraUrlFromInput, inputFromCameraUrl } = sandbox.window.DartsSetup;

describe('setup page: camera address', () => {
  test('just the IP → template http://<IP>:8080/video', () => {
    assert.equal(cameraUrlFromInput('192.168.1.23'), 'http://192.168.1.23:8080/video');
    assert.equal(cameraUrlFromInput('  192.168.1.23 '), 'http://192.168.1.23:8080/video');
    assert.equal(cameraUrlFromInput('phone.local'), 'http://phone.local:8080/video');
  });

  test('IP with port → /video on that port; with a path → kept', () => {
    assert.equal(cameraUrlFromInput('192.168.1.23:4444'), 'http://192.168.1.23:4444/video');
    assert.equal(cameraUrlFromInput('192.168.1.23:4444/video/mjpeg'), 'http://192.168.1.23:4444/video/mjpeg');
  });

  test('full URLs stay as they are; empty → no camera', () => {
    assert.equal(cameraUrlFromInput('http://192.168.1.23:4747/mjpegfeed'), 'http://192.168.1.23:4747/mjpegfeed');
    assert.equal(cameraUrlFromInput('HTTPS://cam/video'), 'HTTPS://cam/video');
    assert.equal(cameraUrlFromInput(''), '');
    assert.equal(cameraUrlFromInput('   '), '');
  });

  test('a saved URL is shown as just the IP if it follows the template', () => {
    assert.equal(inputFromCameraUrl('http://192.168.1.23:8080/video'), '192.168.1.23');
    assert.equal(inputFromCameraUrl('http://192.168.1.23:4444/video/mjpeg'), 'http://192.168.1.23:4444/video/mjpeg');
    assert.equal(inputFromCameraUrl(''), '');
    // round trip
    for (const url of ['http://10.0.0.2:8080/video', 'http://10.0.0.2:4747/mjpegfeed']) {
      assert.equal(cameraUrlFromInput(inputFromCameraUrl(url)), url);
    }
  });
});
