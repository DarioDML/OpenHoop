Pod::Spec.new do |s|
  s.name           = 'ChunkCodec'
  s.version        = '1.0.0'
  s.summary        = 'Compresses and hashes raw history chunks and export zip entries'
  s.description    = 'Deflates and hashes the raw frames of a history chunk off the JavaScript thread.'
  s.license        = 'GPL-3.0-only'
  s.author         = 'OpenHoop'
  s.homepage       = 'https://github.com/DarioDML/OpenHoop'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/DarioDML/OpenHoop.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'CryptoKit'
  s.libraries      = 'compression', 'z'
  s.source_files   = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
