#!/usr/bin/env ruby
# Stops a broken GitHub Actions file before it reaches master, where it would block every deal post.
#   ruby scripts/check-workflows.rb [dir]     default dir: .github/workflows
# Uses only Ruby's standard library (present on macOS and on GitHub's ubuntu runners).
require 'yaml'

dir = ARGV[0] || File.expand_path('../.github/workflows', __dir__)
files = Dir[File.join(dir, '*.{yml,yaml}')].sort
abort "no workflow files in #{dir}" if files.empty?
errors = []

files.each do |file|
  name = File.basename(file)
  begin
    doc = YAML.safe_load(File.read(file, encoding: 'UTF-8'))
  rescue Psych::Exception => e
    errors << "#{name}: invalid YAML: #{e.message}"
    next
  end
  unless doc.is_a?(Hash)
    errors << "#{name}: not a workflow"
    next
  end
  # YAML 1.1 reads a bare `on:` key as true.
  errors << "#{name}: no `on:` trigger" unless doc.key?('on') || doc.key?(true)
  jobs = doc['jobs']
  unless jobs.is_a?(Hash) && !jobs.empty?
    errors << "#{name}: no jobs"
    next
  end
  jobs.each do |id, job|
    unless job.is_a?(Hash)
      errors << "#{name}: job #{id} is empty"
      next
    end
    next if job['uses'] # reusable workflow: no steps of its own
    errors << "#{name}: job #{id} has no runs-on" unless job['runs-on']
    steps = job['steps']
    unless steps.is_a?(Array) && !steps.empty?
      errors << "#{name}: job #{id} has no steps"
      next
    end
    steps.each_with_index do |step, i|
      at = "#{name}: job #{id}, step #{i + 1}"
      unless step.is_a?(Hash)
        errors << "#{at}: not a step"
        next
      end
      errors << "#{at}: name must be text" if step.key?('name') && !step['name'].is_a?(String)
      errors << "#{at}: needs exactly one of `run` or `uses`" unless step.key?('run') ^ step.key?('uses')
    end
  end
end

if errors.empty?
  puts "OK: #{files.length} workflow files"
else
  warn errors.map { |e| "ERROR #{e}" }
  exit 1
end
