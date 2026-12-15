Pod::Spec.new do |s|
  s.name           = 'SmartWake'
  s.version        = '1.0.0'
  s.summary        = 'Wakes the app for the smart alarm'
  s.description    = 'Wakes OpenHoop at a set time with a delayed Bluetooth connection to the band.'
  s.license        = 'GPL-3.0-only'
  s.author         = 'OpenHoop'
  s.homepage       = 'https://github.com/DarioDML/OpenHoop'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/DarioDML/OpenHoop.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'CoreBluetooth', 'BackgroundTasks'
  s.source_files   = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
