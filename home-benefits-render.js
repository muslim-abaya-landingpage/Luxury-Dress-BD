(function () {
  'use strict';
  var root = document.getElementById('tasnimBenefits');
  if (!root) return;
  var text = function (value) { return String(value == null ? '' : value); };
  function make(tag, className, value) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (value != null) node.textContent = text(value);
    return node;
  }
  function render(data) {
    if (!data || data.enabled === false || !Array.isArray(data.cards) || data.cards.length !== 5) return;
    var heading = document.getElementById('tasnimBenefitsHeading');
    var eyebrow = document.getElementById('tasnimBenefitsEyebrow');
    if (heading) heading.textContent = text(data.heading);
    if (eyebrow) eyebrow.textContent = text(data.eyebrow);
    var list = document.getElementById('tasnimBenefitsGrid');
    if (!list) return;
    var fragment = document.createDocumentFragment();
    data.cards.forEach(function (card, index) {
      var article = make('article', 'tasnim-benefit-card');
      article.setAttribute('aria-labelledby', 'tasnimBenefitProblem' + index);
      var problem = make('div', 'tasnim-benefit-side tasnim-benefit-problem');
      var problemTag = make('p', 'tasnim-benefit-label', '😩 সমস্যা');
      var problemMark = make('span', 'tasnim-benefit-mark', card.problemEmoji);
      problemMark.setAttribute('aria-hidden', 'true');
      var problemTitle = make('h3', 'tasnim-benefit-title', card.problemTitle);
      problemTitle.id = 'tasnimBenefitProblem' + index;
      var problemDesc = make('p', 'tasnim-benefit-description', card.problemDescription);
      problem.append(problemTag, problemMark, problemTitle, problemDesc);
      var arrow = make('div', 'tasnim-benefit-arrow', '→');
      arrow.setAttribute('aria-hidden', 'true');
      var solution = make('div', 'tasnim-benefit-side tasnim-benefit-solution');
      var solutionTag = make('p', 'tasnim-benefit-label', '✓ তাসনিম · স্বস্তি');
      var solutionMark = make('span', 'tasnim-benefit-mark', card.solutionEmoji);
      solutionMark.setAttribute('aria-hidden', 'true');
      var solutionTitle = make('h4', 'tasnim-benefit-title', card.solutionTitle);
      var solutionDesc = make('p', 'tasnim-benefit-description', card.solutionDescription);
      solution.append(solutionTag, solutionMark, solutionTitle, solutionDesc);
      article.append(problem, arrow, solution);
      fragment.appendChild(article);
    });
    list.replaceChildren(fragment);
    root.hidden = false;
  }
  fetch('/home-benefits.json', { credentials: 'same-origin', cache: 'no-cache' })
    .then(function (response) { if (!response.ok) throw new Error('benefits not found'); return response.json(); })
    .then(render)
    .catch(function () { /* Fail closed: keep the section hidden if content is unavailable. */ });
})();
