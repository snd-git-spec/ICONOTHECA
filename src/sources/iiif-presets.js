'use strict';

/**
 * IIIF Image API 2.x — full region, default quality, JPEG.
 * @param {string} imageIdBase - Service URL through image identifier (no `/full/` segment yet)
 * @param {string} size - Size path segment, e.g. `512,` or `!1200,1200`
 * @returns {string}
 */
function iiifImage2FullDefaultJpeg(imageIdBase, size) {
  if (!imageIdBase || !size) return '';
  var b = String(imageIdBase).replace(/\/$/, '');
  return b + '/full/' + size + '/0/default.jpg';
}

module.exports = { iiifImage2FullDefaultJpeg };
