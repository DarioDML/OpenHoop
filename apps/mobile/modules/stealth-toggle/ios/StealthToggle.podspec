Pod::Spec.new do |s|
  s.name           = 'StealthToggle'
  s.version        = '1.0.0'
  s.summary        = 'One-tap Stealth mode from the home screen'
  s.description    = 'Flips the OpenHoop Stealth mode setting from a home-screen quick action.'
  s.license        = 'GPL-3.0-only'
  s.author         = 'OpenHoop'
  s.homepage       = 'https://github.com/DarioDML/OpenHoop'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/DarioDML/OpenHoop.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files   = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
